import { prismadb } from "@/lib/prisma";
import { AuthzUser } from "../session";
import { AuthorizationError } from "../errors";
import { assertIdString, assertIdStrings, isIdString } from "../ids";
import { isManagerOrAdmin } from "../roles";
import { NO_ROWS, assertHandledRole, isUnhandledRole } from "./unhandled-role";
import { partnerAccountWhere, partnerVisibleAccountWhere } from "./partner";
import { CAMPAIGN_NOT_DELETED } from "./campaign-not-deleted";
import type { AccountsReader } from "@/lib/crm/transaction";

// Partner writes (spec § Writes). A partner may create and edit contacts,
// leads, opportunities, CRM tasks and activities on his partner accounts and
// edit their ordinary fields. A write assert lets him through only when the
// call site passes PARTNER_EDIT; deletes, restores and every other write leave
// it out, so a partner is refused there by default.
export interface WriteOptions {
  partnerEdit?: boolean;
}
export const PARTNER_EDIT: WriteOptions = { partnerEdit: true };

// Partner write check: refused without the opt-in, else the row must sit on
// one of his partner accounts (never his own company account).
async function partnerCanWrite(
  user: AuthzUser,
  opts: WriteOptions | undefined,
  find: (account: ReturnType<typeof partnerAccountWhere>) => Promise<unknown>,
): Promise<void> {
  if (!opts?.partnerEdit) throw new AuthorizationError();
  if (!(await find(partnerAccountWhere(user.id)))) throw new AuthorizationError();
}

type ContactWhere = NonNullable<
  Parameters<typeof prismadb.crm_Contacts.updateMany>[0]
>["where"];
type TargetWhere = NonNullable<
  Parameters<typeof prismadb.crm_Targets.updateMany>[0]
>["where"];

function contactScopedWhere(user: AuthzUser, contactId: string): ContactWhere {
  if (isManagerOrAdmin(user)) {
    return { id: contactId };
  }
  // user role: own contact (assigned or creator).
  return {
    id: contactId,
    OR: [
      { assigned_to: user.id },
      { createdBy: user.id },
    ],
  };
}

function targetScopedWhere(user: AuthzUser, targetId: string): TargetWhere {
  if (isManagerOrAdmin(user)) {
    return { id: targetId };
  }
  return { id: targetId, created_by: user.id };
}

export async function tryScopedUpdateContact(
  user: AuthzUser,
  contactId: string,
  data: Record<string, string>,
): Promise<boolean> {
  if (isUnhandledRole(user) || !isIdString(contactId)) return false;
  const result = await prismadb.crm_Contacts.updateMany({
    where: contactScopedWhere(user, contactId),
    data: { ...data, updatedBy: user.id },
  });
  return result.count > 0;
}

export async function tryScopedUpdateTarget(
  user: AuthzUser,
  targetId: string,
  data: Record<string, string>,
): Promise<boolean> {
  if (isUnhandledRole(user) || !isIdString(targetId)) return false;
  const result = await prismadb.crm_Targets.updateMany({
    where: targetScopedWhere(user, targetId),
    data: { ...data, updatedBy: user.id },
  });
  return result.count > 0;
}

// Phase B1 write scope helper (kept for assertCanWriteContact).
// Read path now uses contactReadScopeWhere (D2) which adds linked-account scope.
async function findContactInScope(user: AuthzUser, contactId: string) {
  if (isUnhandledRole(user)) return null;
  if (isManagerOrAdmin(user)) {
    return prismadb.crm_Contacts.findFirst({
      where: { id: contactId },
      select: { id: true },
    });
  }
  return prismadb.crm_Contacts.findFirst({
    where: {
      id: contactId,
      OR: [
        { assigned_to: user.id },
        { createdBy: user.id },
      ],
    },
    select: { id: true },
  });
}

async function findTargetInScope(user: AuthzUser, targetId: string) {
  if (isUnhandledRole(user)) return null;
  if (isManagerOrAdmin(user)) {
    return prismadb.crm_Targets.findFirst({
      where: { id: targetId },
      select: { id: true },
    });
  }
  return prismadb.crm_Targets.findFirst({
    where: { id: targetId, created_by: user.id },
    select: { id: true },
  });
}

export async function assertCanReadContact(
  user: AuthzUser,
  contactId: string,
): Promise<void> {
  assertIdString(contactId);
  const row = await prismadb.crm_Contacts.findFirst({
    where: { id: contactId, ...contactReadScopeWhere(user) },
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

export async function assertCanWriteContact(
  user: AuthzUser,
  contactId: string,
  opts?: WriteOptions,
): Promise<void> {
  assertIdString(contactId);
  if (user.role === "partner") {
    return partnerCanWrite(user, opts, (account) =>
      prismadb.crm_Contacts.findFirst({
        where: { id: contactId, deletedAt: null, assigned_accounts: account },
        select: { id: true },
      }),
    );
  }
  const row = await findContactInScope(user, contactId);
  if (!row) throw new AuthorizationError();
}

export async function assertCanReadTarget(
  user: AuthzUser,
  targetId: string,
): Promise<void> {
  assertIdString(targetId);
  const row = await findTargetInScope(user, targetId);
  if (!row) throw new AuthorizationError();
}

export async function assertCanWriteTarget(
  user: AuthzUser,
  targetId: string,
): Promise<void> {
  assertIdString(targetId);
  const row = await findTargetInScope(user, targetId);
  if (!row) throw new AuthorizationError();
}

export async function filterAuthorizedContactIds(
  user: AuthzUser,
  contactIds: string[],
): Promise<string[]> {
  assertIdStrings(contactIds);
  if (contactIds.length === 0) return [];
  const rows = await prismadb.crm_Contacts.findMany({
    where: { id: { in: contactIds }, ...contactReadScopeWhere(user) },
    select: { id: true },
  });
  return rows.map((r: { id: string }) => r.id);
}

// Write decisions on a set of contacts (bulk enrichment). Same rows as the
// read filter for the internal roles; none for a partner or an unknown role.
export async function filterWritableContactIds(
  user: AuthzUser,
  contactIds: string[],
): Promise<string[]> {
  assertIdStrings(contactIds);
  if (isUnhandledRole(user)) return [];
  return filterAuthorizedContactIds(user, contactIds);
}

export async function filterAuthorizedAccountIds(
  user: AuthzUser,
  accountIds: string[],
): Promise<string[]> {
  assertIdStrings(accountIds);
  if (accountIds.length === 0) return [];
  const rows = await prismadb.crm_Accounts.findMany({
    where: { id: { in: accountIds }, ...accountReadScopeWhere(user) },
    select: { id: true },
  });
  return rows.map((r: { id: string }) => r.id);
}

export async function filterAuthorizedLeadIds(
  user: AuthzUser,
  leadIds: string[],
): Promise<string[]> {
  assertIdStrings(leadIds);
  if (leadIds.length === 0) return [];
  const rows = await prismadb.crm_Leads.findMany({
    where: { id: { in: leadIds }, ...leadReadScopeWhere(user) },
    select: { id: true },
  });
  return rows.map((r: { id: string }) => r.id);
}

export async function filterAuthorizedOpportunityIds(
  user: AuthzUser,
  opportunityIds: string[],
): Promise<string[]> {
  assertIdStrings(opportunityIds);
  if (opportunityIds.length === 0) return [];
  const rows = await prismadb.crm_Opportunities.findMany({
    where: { id: { in: opportunityIds }, ...opportunityReadScopeWhere(user) },
    select: { id: true },
  });
  return rows.map((r: { id: string }) => r.id);
}

export async function assertCanCancelContactEnrichment(
  user: AuthzUser,
  enrichmentId: string,
): Promise<void> {
  assertIdString(enrichmentId);
  assertHandledRole(user);
  const row = (await prismadb.crm_Contact_Enrichment.findUnique({
    where: { id: enrichmentId },
    select: { id: true, triggeredBy: true },
  })) as { id: string; triggeredBy: string | null } | null;
  if (!row) throw new AuthorizationError();
  if (isManagerOrAdmin(user)) return;
  if (row.triggeredBy !== user.id) throw new AuthorizationError();
}

export async function assertCanCancelTargetEnrichment(
  user: AuthzUser,
  enrichmentId: string,
): Promise<void> {
  assertIdString(enrichmentId);
  assertHandledRole(user);
  const row = (await prismadb.crm_Target_Enrichment.findUnique({
    where: { id: enrichmentId },
    select: { id: true, triggeredBy: true },
  })) as { id: string; triggeredBy: string | null } | null;
  if (!row) throw new AuthorizationError();
  if (isManagerOrAdmin(user)) return;
  if (row.triggeredBy !== user.id) throw new AuthorizationError();
}

export async function filterAuthorizedTargetIds(
  user: AuthzUser,
  targetIds: string[],
): Promise<string[]> {
  assertIdStrings(targetIds);
  if (targetIds.length === 0 || isUnhandledRole(user)) return [];
  const baseWhere =
    isManagerOrAdmin(user)
      ? { id: { in: targetIds } }
      : { id: { in: targetIds }, created_by: user.id };
  const rows = await prismadb.crm_Targets.findMany({
    where: baseWhere,
    select: { id: true },
  });
  return rows.map((r: { id: string }) => r.id);
}

// Internal: the OR clauses describing user-level account ownership.
// Exported via accountReadScopeWhere; D2 will reuse for nested linked-account scope.
export function accountUserScopeOR(userId: string) {
  return [
    { assigned_to: userId },
    { createdBy: userId },
    { watchers: { some: { user_id: userId } } },
  ];
}

// Build a Prisma where for "this user can read this account".
// Manager/admin: { deletedAt: null }
// User:           { deletedAt: null, OR: accountUserScopeOR(user.id) }
export function accountReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) {
    return { deletedAt: null };
  }
  if (user.role === "partner") {
    return { deletedAt: null, OR: partnerVisibleAccountWhere(user.id).OR };
  }
  if (isUnhandledRole(user)) return { deletedAt: null, ...NO_ROWS };
  return {
    deletedAt: null,
    OR: accountUserScopeOR(user.id),
  };
}

// Throws AuthorizationError if user can't read this account.
export async function assertCanReadAccount(
  user: AuthzUser,
  accountId: string,
): Promise<void> {
  assertIdString(accountId);
  const row = await prismadb.crm_Accounts.findFirst({
    where: { id: accountId, ...accountReadScopeWhere(user) },
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

// `db` is a transaction's client when the account was created in a transaction that has not committed yet.
export async function assertCanWriteAccount(
  user: AuthzUser,
  accountId: string,
  opts?: WriteOptions,
  db: AccountsReader = prismadb,
): Promise<void> {
  assertIdString(accountId);
  if (user.role === "partner") {
    return partnerCanWrite(user, opts, (account) =>
      db.crm_Accounts.findFirst({ where: { id: accountId, ...account }, select: { id: true } }),
    );
  }
  assertHandledRole(user);
  const where =
    isManagerOrAdmin(user)
      ? { id: accountId }
      : {
          id: accountId,
          OR: accountUserScopeOR(user.id),
        };
  const row = await db.crm_Accounts.findFirst({
    where,
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

// ---------------------------------------------------------------------------
// D2: Entity read-scope helpers (Lead / Contact / Opportunity / Contract)
// All four reuse accountUserScopeOR for the nested linked-account branch.
// ---------------------------------------------------------------------------

// crm_Leads → crm_Accounts via `assigned_accounts` (FK accountsIDs).
export function leadReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) {
    return { deletedAt: null };
  }
  if (user.role === "partner") {
    return { deletedAt: null, assigned_accounts: partnerAccountWhere(user.id) };
  }
  if (isUnhandledRole(user)) return { deletedAt: null, ...NO_ROWS };
  return {
    deletedAt: null,
    OR: [
      { assigned_to: user.id },
      { createdBy: user.id },
      { assigned_accounts: { OR: accountUserScopeOR(user.id) } },
    ],
  };
}

// crm_Contacts → crm_Accounts via `assigned_accounts` (FK accountsIDs).
export function contactReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) {
    return { deletedAt: null };
  }
  if (user.role === "partner") {
    return { deletedAt: null, assigned_accounts: partnerVisibleAccountWhere(user.id) };
  }
  if (isUnhandledRole(user)) return { deletedAt: null, ...NO_ROWS };
  return {
    deletedAt: null,
    OR: [
      { assigned_to: user.id },
      { createdBy: user.id },
      { assigned_accounts: { OR: accountUserScopeOR(user.id) } },
    ],
  };
}

// crm_Opportunities → crm_Accounts via `assigned_account` (FK account).
export function opportunityReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) {
    return { deletedAt: null };
  }
  if (user.role === "partner") {
    return { deletedAt: null, assigned_account: partnerAccountWhere(user.id) };
  }
  if (isUnhandledRole(user)) return { deletedAt: null, ...NO_ROWS };
  return {
    deletedAt: null,
    OR: [
      { assigned_to: user.id },
      { createdBy: user.id },
      { assigned_account: { OR: accountUserScopeOR(user.id) } },
    ],
  };
}

// crm_Contracts → crm_Accounts via `assigned_account` (FK account).
export function contractReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) {
    return { deletedAt: null };
  }
  if (user.role === "partner") {
    return { deletedAt: null, assigned_account: partnerAccountWhere(user.id) };
  }
  if (isUnhandledRole(user)) return { deletedAt: null, ...NO_ROWS };
  return {
    deletedAt: null,
    OR: [
      { assigned_to: user.id },
      { createdBy: user.id },
      { assigned_account: { OR: accountUserScopeOR(user.id) } },
    ],
  };
}

export async function assertCanReadLead(
  user: AuthzUser,
  leadId: string,
): Promise<void> {
  assertIdString(leadId);
  const row = await prismadb.crm_Leads.findFirst({
    where: { id: leadId, ...leadReadScopeWhere(user) },
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

export async function assertCanReadOpportunity(
  user: AuthzUser,
  opportunityId: string,
): Promise<void> {
  assertIdString(opportunityId);
  const row = await prismadb.crm_Opportunities.findFirst({
    where: { id: opportunityId, ...opportunityReadScopeWhere(user) },
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

export async function assertCanReadContract(
  user: AuthzUser,
  contractId: string,
): Promise<void> {
  assertIdString(contractId);
  const row = await prismadb.crm_Contracts.findFirst({
    where: { id: contractId, ...contractReadScopeWhere(user) },
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

// ---------------------------------------------------------------------------
// D3.T1: Target + Target-list read-scope helpers.
// Both crm_Targets and crm_TargetLists support soft-delete (deletedAt).
// assertCanReadTarget (B1) is reused as-is for the per-row target check.
// ---------------------------------------------------------------------------

export function targetReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) return { deletedAt: null };
  if (isUnhandledRole(user)) return { deletedAt: null, ...NO_ROWS };
  return { deletedAt: null, created_by: user.id };
}

export function targetListReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) return { deletedAt: null };
  if (isUnhandledRole(user)) return { deletedAt: null, ...NO_ROWS };
  return { deletedAt: null, created_by: user.id };
}

export async function assertCanReadTargetList(
  user: AuthzUser,
  listId: string,
): Promise<void> {
  assertIdString(listId);
  const row = await prismadb.crm_TargetLists.findFirst({
    where: { id: listId, ...targetListReadScopeWhere(user) },
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

// ── Write-scope asserts (Workstream A — GHSA-qwhm-9fcm-p878) ─────────────────
// Mirror assertCanWriteAccount: admin/manager unrestricted; user scoped to the
// model's ownership columns. Exact columns differ per model — see each helper.

export async function assertCanWriteLead(
  user: AuthzUser,
  leadId: string,
  opts?: WriteOptions,
): Promise<void> {
  assertIdString(leadId);
  if (user.role === "partner") {
    return partnerCanWrite(user, opts, (account) =>
      prismadb.crm_Leads.findFirst({
        where: { id: leadId, deletedAt: null, assigned_accounts: account },
        select: { id: true },
      }),
    );
  }
  assertHandledRole(user);
  const where =
    isManagerOrAdmin(user)
      ? { id: leadId, deletedAt: null }
      : { id: leadId, deletedAt: null, OR: [{ assigned_to: user.id }, { createdBy: user.id }] };
  const row = await prismadb.crm_Leads.findFirst({ where, select: { id: true } });
  if (!row) throw new AuthorizationError();
}

export async function assertCanWriteOpportunity(
  user: AuthzUser,
  opportunityId: string,
  opts?: WriteOptions,
): Promise<void> {
  assertIdString(opportunityId);
  if (user.role === "partner") {
    return partnerCanWrite(user, opts, (account) =>
      prismadb.crm_Opportunities.findFirst({
        where: { id: opportunityId, deletedAt: null, assigned_account: account },
        select: { id: true },
      }),
    );
  }
  assertHandledRole(user);
  const where =
    isManagerOrAdmin(user)
      ? { id: opportunityId, deletedAt: null }
      : { id: opportunityId, deletedAt: null, OR: [{ assigned_to: user.id }, { createdBy: user.id }] };
  const row = await prismadb.crm_Opportunities.findFirst({ where, select: { id: true } });
  if (!row) throw new AuthorizationError();
}

export async function assertCanWriteContract(
  user: AuthzUser,
  contractId: string,
): Promise<void> {
  assertIdString(contractId);
  assertHandledRole(user);
  const where =
    isManagerOrAdmin(user)
      ? { id: contractId, deletedAt: null }
      : { id: contractId, deletedAt: null, OR: [{ assigned_to: user.id }, { createdBy: user.id }] };
  const row = await prismadb.crm_Contracts.findFirst({ where, select: { id: true } });
  if (!row) throw new AuthorizationError();
}

// crm_TargetLists has NO assigned_to — ownership is created_by only.
export async function assertCanWriteTargetList(
  user: AuthzUser,
  listId: string,
): Promise<void> {
  assertIdString(listId);
  assertHandledRole(user);
  const where =
    isManagerOrAdmin(user)
      ? { id: listId, deletedAt: null }
      : { id: listId, deletedAt: null, created_by: user.id };
  const row = await prismadb.crm_TargetLists.findFirst({ where, select: { id: true } });
  if (!row) throw new AuthorizationError();
}

// crm_Accounts_Tasks has NO deletedAt (hard delete). Ownership = creator or assignee.
// NOTE: this covers creator/assignee. Broadening to parent-account writers is a
// deliberate, safe narrowing deferred here (it would only widen access).
export async function assertCanWriteCrmTask(
  user: AuthzUser,
  taskId: string,
  opts?: WriteOptions,
): Promise<void> {
  assertIdString(taskId);
  if (user.role === "partner") {
    return partnerCanWrite(user, opts, (account) =>
      prismadb.crm_Accounts_Tasks.findFirst({
        where: {
          id: taskId,
          OR: [{ crm_accounts: account }, { opportunity: { assigned_account: account } }],
        },
        select: { id: true },
      }),
    );
  }
  assertHandledRole(user);
  const where =
    isManagerOrAdmin(user)
      ? { id: taskId }
      : { id: taskId, OR: [{ createdBy: user.id }, { user: user.id }] };
  const row = await prismadb.crm_Accounts_Tasks.findFirst({ where, select: { id: true } });
  if (!row) throw new AuthorizationError();
}

// CRM tasks (crm_Accounts_Tasks) read scope. User: tasks he created or is
// assigned, or on an account he can read (what the account page shows).
// Partner: only tasks on his accounts, directly or via an opportunity.
export function crmTaskReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) return {};
  if (user.role === "partner") {
    const account = partnerAccountWhere(user.id);
    return {
      OR: [
        { crm_accounts: account },
        { opportunity: { assigned_account: account } },
      ],
    };
  }
  if (isUnhandledRole(user)) return { ...NO_ROWS };
  return {
    OR: [
      { createdBy: user.id },
      { user: user.id },
      { crm_accounts: { deletedAt: null, OR: accountUserScopeOR(user.id) } },
    ],
  };
}

// Line items carry no ownership column; authority is the parent opportunity/contract
// (correct because a line-item write recomputes the parent's totals). Resolve the
// parent id from the line-item row, then delegate to the parent write assert.
export async function assertCanWriteOpportunityLineItem(
  user: AuthzUser,
  lineItemId: string,
): Promise<void> {
  assertIdString(lineItemId);
  const row = await prismadb.crm_OpportunityLineItems.findUnique({
    where: { id: lineItemId },
    select: { opportunityId: true },
  });
  if (!row) throw new AuthorizationError();
  await assertCanWriteOpportunity(user, row.opportunityId);
}

export async function assertCanWriteContractLineItem(
  user: AuthzUser,
  lineItemId: string,
): Promise<void> {
  assertIdString(lineItemId);
  const row = await prismadb.crm_ContractLineItems.findUnique({
    where: { id: lineItemId },
    select: { contractId: true },
  });
  if (!row) throw new AuthorizationError();
  await assertCanWriteContract(user, row.contractId);
}

// ---------------------------------------------------------------------------
// E3.T1: Document read/write scope helpers (linked-entity aware).
// Documents have multi-faceted ownership: created_by_user, createdBy (legacy),
// assigned_user, visibility="public", plus link junctions to
// accounts/leads/contacts/opportunities. User scope unions all of these;
// manager/admin get bare deletedAt-only read.
// ---------------------------------------------------------------------------

export function documentReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) {
    return { deletedAt: null };
  }
  if (user.role === "partner") {
    // Only through his accounts: no created_by_user, assigned_user or public.
    const account = partnerAccountWhere(user.id);
    return {
      deletedAt: null,
      OR: [
        { accounts: { some: { account } } },
        { leads: { some: { lead: { assigned_accounts: account } } } },
        { contacts: { some: { contact: { assigned_accounts: account } } } },
        { opportunities: { some: { opportunity: { assigned_account: account } } } },
      ],
    };
  }
  if (isUnhandledRole(user)) return { deletedAt: null, ...NO_ROWS };
  return {
    deletedAt: null,
    OR: [
      { created_by_user: user.id },
      { createdBy: user.id }, // legacy duplicate
      { assigned_user: user.id },
      { visibility: "public" },
      // Linked-entity scope (junction relations)
      { accounts: { some: { account: { OR: accountUserScopeOR(user.id) } } } },
      {
        leads: {
          some: {
            lead: { OR: [{ assigned_to: user.id }, { createdBy: user.id }] },
          },
        },
      },
      {
        contacts: {
          some: {
            contact: {
              OR: [
                { assigned_to: user.id },
                { createdBy: user.id },
              ],
            },
          },
        },
      },
      {
        opportunities: {
          some: {
            opportunity: {
              OR: [
                { assigned_to: user.id },
                { createdBy: user.id },
              ],
            },
          },
        },
      },
    ],
  };
}

export async function assertCanReadDocument(
  user: AuthzUser,
  documentId: string,
): Promise<void> {
  assertIdString(documentId);
  const row = await prismadb.documents.findFirst({
    where: { id: documentId, ...documentReadScopeWhere(user) },
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

export async function assertCanWriteDocument(
  user: AuthzUser,
  documentId: string,
): Promise<void> {
  assertIdString(documentId);
  assertHandledRole(user);
  return assertCanReadDocument(user, documentId);
}

export async function filterAuthorizedDocumentIds(
  user: AuthzUser,
  documentIds: string[],
): Promise<string[]> {
  assertIdStrings(documentIds);
  if (documentIds.length === 0) return [];
  const rows = await prismadb.documents.findMany({
    where: { id: { in: documentIds }, ...documentReadScopeWhere(user) },
    select: { id: true },
  });
  return rows.map((r: { id: string }) => r.id);
}

// Write decisions on a set of documents (bulk delete, link, change type).
// Same rows as the read filter for the internal roles; a partner (and any
// role without full rules) may not write documents, so none.
export async function filterWritableDocumentIds(
  user: AuthzUser,
  documentIds: string[],
): Promise<string[]> {
  assertIdStrings(documentIds);
  if (isUnhandledRole(user)) return [];
  return filterAuthorizedDocumentIds(user, documentIds);
}

// ---------------------------------------------------------------------------
// D3.T3: Activity / audit dispatch helper.
// Resolves an entityType string to the matching assertCanRead* helper.
// Used by activity-feed (T4) and audit-log-by-entity (T5).
// Unknown entity types: managers/admins pass; everyone else is denied.
// ---------------------------------------------------------------------------
export async function assertCanReadActivityForEntity(
  user: AuthzUser,
  entityType: string,
  entityId: string,
): Promise<void> {
  assertIdString(entityId);
  const type = entityType.toLowerCase();
  if (user.role === "partner" && (type === "account" || type === "contact")) {
    // No activities on his own company account or its contacts.
    const account = partnerAccountWhere(user.id);
    const row =
      type === "account"
        ? await prismadb.crm_Accounts.findFirst({ where: { id: entityId, ...account }, select: { id: true } })
        : await prismadb.crm_Contacts.findFirst({
            where: { id: entityId, deletedAt: null, assigned_accounts: account },
            select: { id: true },
          });
    if (!row) throw new AuthorizationError();
    return;
  }
  switch (type) {
    case "account":
      return assertCanReadAccount(user, entityId);
    case "lead":
      return assertCanReadLead(user, entityId);
    case "contact":
      return assertCanReadContact(user, entityId);
    case "opportunity":
      return assertCanReadOpportunity(user, entityId);
    case "contract":
      return assertCanReadContract(user, entityId);
    case "target":
      return assertCanReadTarget(user, entityId);
    case "target_list":
    case "targetlist":
      return assertCanReadTargetList(user, entityId);
    default:
      if (!isManagerOrAdmin(user)) throw new AuthorizationError();
      return;
  }
}

// ---------------------------------------------------------------------------
// E2.T1: Campaign + campaign-template read/write scope helpers.
// crm_campaigns has two delete markers (UI: `status: "deleted"`, MCP:
// `deletedAt`); CAMPAIGN_NOT_DELETED hides both and keeps NULL status. It sits
// in AND so callers can still spread their own status/deletedAt/OR keys.
// crm_campaign_templates uses `deletedAt: null` like other CRM entities.
// Write helpers delegate to read for now; can split later if needed.
// ---------------------------------------------------------------------------

export function campaignReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) {
    return { AND: [CAMPAIGN_NOT_DELETED] };
  }
  if (isUnhandledRole(user)) return { AND: [CAMPAIGN_NOT_DELETED], ...NO_ROWS };
  return { AND: [CAMPAIGN_NOT_DELETED], created_by: user.id };
}

export function campaignTemplateReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) {
    return { deletedAt: null };
  }
  if (isUnhandledRole(user)) return { deletedAt: null, ...NO_ROWS };
  return { deletedAt: null, created_by: user.id };
}

export async function assertCanReadCampaign(
  user: AuthzUser,
  id: string,
): Promise<void> {
  assertIdString(id);
  const row = await prismadb.crm_campaigns.findFirst({
    where: { id, ...campaignReadScopeWhere(user) },
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

export async function assertCanWriteCampaign(
  user: AuthzUser,
  id: string,
): Promise<void> {
  assertIdString(id);
  return assertCanReadCampaign(user, id);
}

export async function assertCanReadTemplate(
  user: AuthzUser,
  id: string,
): Promise<void> {
  assertIdString(id);
  const row = await prismadb.crm_campaign_templates.findFirst({
    where: { id, ...campaignTemplateReadScopeWhere(user) },
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

export async function assertCanWriteTemplate(
  user: AuthzUser,
  id: string,
): Promise<void> {
  assertIdString(id);
  return assertCanReadTemplate(user, id);
}

// ---------------------------------------------------------------------------
// E4.T1: Board + task scope helpers (Projects module).
// Boards: owner (`user`) + sharedWith uuid[] + visibility="public" + watchers junction.
// Tasks:  scope by parent board via assigned_section.board_relation.
// Write: board owner only (or manager/admin); task assignees get write bypass
//        for status-only updates (per plan; route enforces field whitelist).
// ---------------------------------------------------------------------------

export function boardReadScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) {
    return { deletedAt: null };
  }
  if (isUnhandledRole(user)) return { deletedAt: null, ...NO_ROWS };
  return {
    deletedAt: null,
    OR: [
      { user: user.id },
      { sharedWith: { has: user.id } },
      { visibility: "public" },
      { watchers: { some: { user_id: user.id } } },
    ],
  };
}

export function boardWriteScopeWhere(user: AuthzUser) {
  if (isManagerOrAdmin(user)) {
    return { deletedAt: null };
  }
  if (isUnhandledRole(user)) return { deletedAt: null, ...NO_ROWS };
  return { deletedAt: null, user: user.id };
}

export async function assertCanReadBoard(
  user: AuthzUser,
  boardId: string,
): Promise<void> {
  assertIdString(boardId);
  const row = await prismadb.boards.findFirst({
    where: { id: boardId, ...boardReadScopeWhere(user) },
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

export async function assertCanWriteBoard(
  user: AuthzUser,
  boardId: string,
): Promise<void> {
  assertIdString(boardId);
  const row = await prismadb.boards.findFirst({
    where: { id: boardId, ...boardWriteScopeWhere(user) },
    select: { id: true },
  });
  if (!row) throw new AuthorizationError();
}

export async function assertCanReadTask(
  user: AuthzUser,
  taskId: string,
): Promise<void> {
  assertIdString(taskId);
  const task = await prismadb.tasks.findUnique({
    where: { id: taskId },
    select: {
      assigned_section: {
        select: { board_relation: { select: { id: true } } },
      },
    },
  });
  const boardId = task?.assigned_section?.board_relation?.id;
  if (!boardId) throw new AuthorizationError();
  return assertCanReadBoard(user, boardId);
}

export async function assertCanWriteTask(
  user: AuthzUser,
  taskId: string,
): Promise<void> {
  assertIdString(taskId);
  const task = await prismadb.tasks.findUnique({
    where: { id: taskId },
    select: {
      user: true,
      assigned_section: {
        select: { board_relation: { select: { id: true } } },
      },
    },
  });
  const boardId = task?.assigned_section?.board_relation?.id;
  if (!boardId) throw new AuthorizationError();
  if (user.role === "user" && task?.user === user.id) return;
  return assertCanWriteBoard(user, boardId);
}

// ---------------------------------------------------------------------------
// Activity write scope.
//
// CRM activity writers (update / soft-delete) now trigger customer-facing
// email: a "meeting" activity is pushed to the owner's Google Calendar with
// sendUpdates:"all", so an unauthorized mutation does not just corrupt a row,
// it mails a real invitee. Gate the writers on ownership, with the usual
// manager/admin escalation used elsewhere in this module.
//
// A missing (or already soft-deleted) activity throws AuthorizationError
// rather than a distinct not-found, matching assertCanWriteTask above and
// avoiding id enumeration.
// ---------------------------------------------------------------------------

export async function assertCanWriteActivity(
  user: AuthzUser,
  activityId: string,
  opts?: WriteOptions,
): Promise<void> {
  assertIdString(activityId);
  if (user.role === "partner") {
    if (!opts?.partnerEdit) throw new AuthorizationError();
    const links = await prismadb.crm_ActivityLinks.findMany({
      where: { activityId, activity: { deletedAt: null } },
      select: { entityType: true, entityId: true },
    });
    return assertPartnerCanLinkActivity(user, links);
  }
  assertHandledRole(user);
  const activity = await prismadb.crm_Activities.findFirst({
    where: { id: activityId, deletedAt: null },
    select: { createdBy: true },
  });
  if (!activity) throw new AuthorizationError();
  if (activity.createdBy && activity.createdBy === user.id) return;
  if (isManagerOrAdmin(user)) return;
  throw new AuthorizationError();
}

// A partner's activity must hang off his partner records only: at least one
// link, and every link on an account, contact, lead or opportunity he may edit.
export async function assertPartnerCanLinkActivity(
  user: AuthzUser,
  links: { entityType: string; entityId: string }[],
): Promise<void> {
  if (user.role !== "partner" || links.length === 0) throw new AuthorizationError();
  for (const { entityType, entityId } of links) {
    switch (entityType.toLowerCase()) {
      case "account":
        await assertCanWriteAccount(user, entityId, PARTNER_EDIT);
        break;
      case "contact":
        await assertCanWriteContact(user, entityId, PARTNER_EDIT);
        break;
      case "lead":
        await assertCanWriteLead(user, entityId, PARTNER_EDIT);
        break;
      case "opportunity":
        await assertCanWriteOpportunity(user, entityId, PARTNER_EDIT);
        break;
      default:
        throw new AuthorizationError();
    }
  }
}

// Linking an activity to a record is a write on that record. A partner's links
// go through assertPartnerCanLinkActivity (the full set he ends up with); anyone
// else needs write on each record he adds. Links in `current` are already on
// the activity and are not checked again: edit forms resend them.
const ASSERT_CAN_WRITE_LINKED: Record<string, (user: AuthzUser, id: string) => Promise<void>> = {
  account: assertCanWriteAccount,
  contact: assertCanWriteContact,
  lead: assertCanWriteLead,
  opportunity: assertCanWriteOpportunity,
  contract: assertCanWriteContract,
};

export async function assertCanLinkActivity(
  user: AuthzUser,
  links: { entityType: string; entityId: string }[],
  current: { entityType: string; entityId: string }[] = [],
): Promise<void> {
  if (user.role === "partner") return assertPartnerCanLinkActivity(user, links);
  for (const link of links) {
    if (current.some((c) => c.entityType === link.entityType && c.entityId === link.entityId)) continue;
    if (!Object.hasOwn(ASSERT_CAN_WRITE_LINKED, link.entityType)) throw new AuthorizationError();
    await ASSERT_CAN_WRITE_LINKED[link.entityType](user, link.entityId);
  }
}
