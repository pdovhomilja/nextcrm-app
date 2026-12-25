import { prismadb } from "@/lib/prisma";
import { emailTranslator } from "@/lib/email-i18n";
import type { AuthzUser } from "@/lib/authz/session";
import { AuthorizationError } from "@/lib/authz/errors";
import { assertCanWriteAccount, assertCanWriteLead, DELETED_ROW, PARTNER_EDIT } from "@/lib/authz/scopes/crm";
import { partnerAccountWhere } from "@/lib/authz/scopes/partner";
import { assertAssignableUser } from "@/lib/authz/assignable-user";
import { writeAuditLog, diffObjects } from "@/lib/audit-log";
import { inngest } from "@/inngest/client";
import sendEmail from "@/lib/sendmail";
import { crmTransaction } from "@/lib/crm/transaction";
import { createAccount } from "@/lib/crm/accounts/service";
import { createContact } from "@/lib/crm/contacts/service";
import { createOpportunity } from "@/lib/crm/opportunities/service";
import { LeadError, type LeadCreateInput, type LeadInput } from "./types";

// Lead writes for every caller: server actions, MCP tools and the web-form route.
// Permission checks, the audit log, crm/lead.saved and the assignee email live
// here; revalidatePath stays in the actions. There is no crm/lead.deleted: no
// listener needs it (reads filter deletedAt, and the embedding row is kept so a
// restore needs no re-embed).

async function guard(check: () => Promise<void>) {
  try { await check(); } catch (e) { if (e instanceof AuthorizationError) throw new LeadError("forbidden"); throw e; }
}

// Status, source and type are rows in admin-managed lookup tables. A wrong id is notFound, not an FK error.
async function assertLeadOptions(input: LeadInput) {
  if (input.lead_status_id && !(await prismadb.crm_Lead_Statuses.findUnique({ where: { id: input.lead_status_id } })))
    throw new LeadError("notFound", "Lead status");
  if (input.lead_source_id && !(await prismadb.crm_Lead_Sources.findUnique({ where: { id: input.lead_source_id } })))
    throw new LeadError("notFound", "Lead source");
  if (input.lead_type_id && !(await prismadb.crm_Lead_Types.findUnique({ where: { id: input.lead_type_id } })))
    throw new LeadError("notFound", "Lead type");
}

async function notifyAssignee(lead: { id: string; firstName: string | null; lastName: string }, assigneeId: string) {
  const recipient = await prismadb.users.findFirst({ where: { id: assigneeId } });
  if (!recipient?.email) return;
  const name = [lead.firstName, lead.lastName].filter(Boolean).join(" ");
  const url = `${process.env.NEXT_PUBLIC_APP_URL}/crm/leads/${lead.id}`;
  const { t } = emailTranslator(recipient.userLanguage);
  await sendEmail({
    from: process.env.EMAIL_FROM as string,
    to: recipient.email,
    subject: t("assigned.lead.subject", { name }),
    text: t("assigned.lead.text", { name, url }),
  });
}

function emitSaved(leadId: string) {
  void inngest.send({ name: "crm/lead.saved", data: { record_id: leadId } });
}

/** Unassigned input goes to the caller; a partner always assigns to himself and must link one of his accounts. */
export async function createLead(user: AuthzUser, input: LeadCreateInput) {
  if (user.role === "partner" && !input.accountsIDs) throw new LeadError("forbidden");
  if (input.accountsIDs) await guard(() => assertCanWriteAccount(user, input.accountsIDs!, PARTNER_EDIT));
  const assignee = user.role === "partner" ? user.id : input.assigned_to || user.id;
  if (assignee !== user.id) await guard(() => assertAssignableUser(user, assignee));
  await assertLeadOptions(input);
  const lead = await prismadb.crm_Leads.create({
    data: { v: 1, ...input, assigned_to: assignee, createdBy: user.id, updatedBy: user.id },
  });
  if (assignee !== user.id) await notifyAssignee(lead, assignee);
  await writeAuditLog({ entityType: "lead", entityId: lead.id, action: "created", changes: null, userId: user.id });
  emitSaved(lead.id);
  return lead;
}

/** Leads from the public web form (NEXTCRM_TOKEN): no signed-in user, so no scope check and no assignee. */
export async function createWebLead(input: LeadCreateInput) {
  const lead = await prismadb.crm_Leads.create({ data: { v: 1, ...input } });
  // Marks the row as the web form's, as plugin writes record their plugin id.
  await writeAuditLog({ entityType: "lead", entityId: lead.id, action: "created", changes: [{ field: "web_form", old: null, new: "create-lead-from-web" }] as never, userId: null });
  emitSaved(lead.id);
  return lead;
}

/**
 * Linking a lead to another account needs write access to that account, as in createLead; re-saving the
 * current link (the form sends it on every save) and unlinking are not checked. A partner never changes the
 * assignee or unlinks the account, so he may relink only to another of his accounts.
 */
export async function updateLead(user: AuthzUser, id: string, input: LeadInput) {
  await guard(() => assertCanWriteLead(user, id, PARTNER_EDIT));
  const before = await prismadb.crm_Leads.findUnique({ where: { id, deletedAt: null } });
  const { accountsIDs } = input;
  if (accountsIDs && accountsIDs !== before?.accountsIDs) await guard(() => assertCanWriteAccount(user, accountsIDs, PARTNER_EDIT));
  const partner = user.role === "partner";
  const data = partner ? { ...input, assigned_to: undefined, accountsIDs: input.accountsIDs || undefined } : input;
  // Only a new assignee other than the caller is checked and mailed; re-saving the current one is neither.
  const { assigned_to } = data;
  const newAssignee = assigned_to && assigned_to !== before?.assigned_to && assigned_to !== user.id ? assigned_to : null;
  if (newAssignee) await guard(() => assertAssignableUser(user, newAssignee));
  await assertLeadOptions(data);
  const lead = await prismadb.crm_Leads.update({ where: { id }, data: { v: 1, ...data, updatedBy: user.id } });
  if (newAssignee) await notifyAssignee(lead, newAssignee);
  const changes = before ? diffObjects(before as Record<string, unknown>, lead as Record<string, unknown>) : null;
  await writeAuditLog({ entityType: "lead", entityId: id, action: "updated", changes, userId: user.id });
  emitSaved(id);
  return lead;
}

// Dates as the audit diff stores them.
const plain = (row: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(row));

/**
 * Converts a lead to a deal: the lead's account, else a new one, a contact on it and a deal in the entry stage, as
 * convertTargetToDeal does for a target. It needs the permissions of editing the lead and of creating the deal, and
 * either everything is written or nothing. The row lock makes a second call wait: it gets the same deal back. A lead
 * whose deal was deleted can be converted again. The deal goes to the lead's assignee if active and, for a
 * partner, if the account is theirs, else to the caller.
 */
export async function convertLead(user: AuthzUser, id: string): Promise<{ opportunityId: string }> {
  await guard(() => assertCanWriteLead(user, id, PARTNER_EDIT));
  return crmTransaction(async (tx) => {
    const { db } = tx;
    await db.$queryRaw`SELECT id FROM "crm_Leads" WHERE id = ${id}::uuid FOR UPDATE`;
    // Again: the lead may have been reassigned or unlinked while this call waited for the lock.
    await guard(() => assertCanWriteLead(user, id, PARTNER_EDIT, db));
    const lead = await db.crm_Leads.findUnique({ where: { id, deletedAt: null } });
    if (!lead) throw new LeadError("forbidden");
    if (lead.converted_opportunity_id) {
      const deal = await db.crm_Opportunities.findUnique({ where: { id: lead.converted_opportunity_id, deletedAt: null }, select: { id: true } });
      if (deal) return { opportunityId: deal.id };
    }

    const { firstName, lastName, email } = lead;
    // createContact and createOpportunity refuse a linked account that is deleted or that the user may not edit.
    const account = lead.accountsIDs ?? (await createAccount(user, { name: lead.company?.trim() || lastName }, tx)).id;
    // The same person on that account is not added twice, if the user may link that contact. Not "equals": with mode
    // insensitive it is an ILIKE, where _ and % are wildcards.
    const known = await db.crm_Contacts.findFirst({
      where: {
        accountsIDs: account,
        deletedAt: null,
        ...(email ? { email: { in: [email], mode: "insensitive" as const } } : { first_name: firstName, last_name: lastName }),
        ...(user.role === "user" && { OR: [{ assigned_to: user.id }, { createdBy: user.id }] }),
      },
      orderBy: { created_on: "asc" },
      select: { id: true },
    });
    const contact = known ?? (await createContact(user, {
      first_name: firstName, last_name: lastName, email, office_phone: lead.phone, position: lead.jobTitle, accountsIDs: account,
    }, tx));
    // Entry stage = lowest order.
    const stage = await db.crm_Opportunities_Sales_Stages.findFirst({ orderBy: { order: "asc" }, select: { id: true } });
    const assignee = lead.assigned_to && (await db.users.findFirst({ where: { id: lead.assigned_to, userStatus: "ACTIVE" }, select: { id: true, role: true } }));
    // A partner whose account it is not could not open the deal, but would get its name by mail.
    const canOpen = assignee && (assignee.role !== "partner" ||
      (await db.crm_Accounts.findFirst({ where: { id: account, ...partnerAccountWhere(assignee.id) }, select: { id: true } })));
    const deal = await createOpportunity(user, {
      name: lead.company?.trim() || [firstName, lastName].filter(Boolean).join(" "),
      description: lead.description, account, contact: contact.id, sales_stage: stage?.id,
      assigned_to: canOpen ? assignee.id : undefined,
    }, tx);

    const converted = await db.crm_Leads.update({
      where: { id },
      data: { converted_at: new Date(), converted_opportunity_id: deal.id, accountsIDs: account, updatedBy: user.id },
    });
    tx.after.push(async () => {
      await writeAuditLog({ entityType: "lead", entityId: id, action: "updated", changes: diffObjects(plain(lead), plain(converted)), userId: user.id });
      emitSaved(id);
    });
    return { opportunityId: deal.id };
  });
}

/** Soft delete. Partners are refused (no PARTNER_EDIT). */
export async function deleteLead(user: AuthzUser, id: string) {
  await guard(() => assertCanWriteLead(user, id));
  const lead = await prismadb.crm_Leads.update({ where: { id }, data: { deletedAt: new Date(), deletedBy: user.id } });
  await writeAuditLog({ entityType: "lead", entityId: id, action: "deleted", changes: null, userId: user.id });
  return lead;
}

// restoreLead's permission, also read by the archived-record page: whoever passes may see the archived
// lead and restore it. Refused for a missing id and a live lead too.
async function assertCanRestoreLead(user: AuthzUser, id: string) {
  await guard(() => assertCanWriteLead(user, id, DELETED_ROW));
  const row = await prismadb.crm_Leads.findUnique({ where: { id }, select: { deletedAt: true } });
  if (!row?.deletedAt) throw new LeadError("forbidden");
}

/** True when restoreLead would let this user restore this lead: it is archived and in the delete's scope. */
export async function canRestoreLead(user: AuthzUser, id: string): Promise<boolean> {
  try {
    await assertCanRestoreLead(user, id);
    return true;
  } catch (e) {
    if (e instanceof LeadError) return false;
    throw e;
  }
}

/**
 * The same permission as deleteLead (partners refused), and only a deleted lead: a missing id or a live lead is
 * refused and writes no audit row. DELETED_ROW lets assertCanWriteLead match the deleted row.
 */
export async function restoreLead(user: AuthzUser, id: string) {
  await assertCanRestoreLead(user, id);
  // The where repeats the check, so the loser of two parallel restores gets the same refusal (P2025).
  const lead = await prismadb.crm_Leads
    .update({ where: { id, deletedAt: { not: null } }, data: { deletedAt: null, deletedBy: null } })
    .catch((e) => {
      throw (e as { code?: string }).code === "P2025" ? new LeadError("forbidden") : e;
    });
  await writeAuditLog({ entityType: "lead", entityId: id, action: "restored", changes: null, userId: user.id });
  return lead;
}
