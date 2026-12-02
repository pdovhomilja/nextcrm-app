"use server";
import { prismadb } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { crmTransaction } from "@/lib/crm/transaction";
import { createAccount } from "@/lib/crm/accounts/service";
import { createContact } from "@/lib/crm/contacts/service";
import {
  requireAuthenticated,
  assertCanWriteTarget,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";

export async function convertTarget(
  targetId: string
): Promise<{ accountId: string; contactId: string | null } | { error: string }> {
  // This is a directly-callable "use server" action (invoked from
  // UpdateTargetForm as well as via convertTargetToDeal), so it needs its own
  // object-level guard: converting a target creates an account + contact and
  // mutates the target, and must be limited to targets the caller can write.
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return { error: "Unauthorized" };
    throw e;
  }
  try {
    await assertCanWriteTarget(user, targetId);
  } catch (e) {
    if (e instanceof AuthorizationError) return { error: "Forbidden" };
    throw e;
  }

  const target = await prismadb.crm_Targets.findFirst({ where: { id: targetId, deletedAt: null } });
  if (!target) return { error: "Target not found" };

  // Guard: need at least a name for the Account and Contact
  if (!target.company && !target.last_name) {
    return { error: "Target needs a company name or last name to convert" };
  }

  // Idempotency: already converted. An account-only conversion has no contact, so the contact id may be null.
  if (target.converted_at && target.converted_account_id) {
    return {
      accountId: target.converted_account_id,
      contactId: target.converted_contact_id,
    };
  }

  // A target that names a person converts to an account and a contact. A company-only target (no first or
  // last name) converts to the account alone: a contact needs a person, so none is made up from the company.
  // A contact needs a last name, so a target with a first name only gets it as the contact's last name:
  // never a blank last name and never the company's.
  const firstName = target.first_name?.trim();
  const lastName = target.last_name?.trim();
  const namesPerson = Boolean(firstName || lastName);

  try {
    // Same create path as the account and contact forms and MCP tools; the audit rows and saved events
    // follow the commit, and any failure rolls back both records and the target update.
    const { account, contact } = await crmTransaction(async (tx) => {
      const account = await createAccount(user, {
        name: (target.company || target.last_name) as string,
        email: target.company_email ?? undefined,
        office_phone: target.company_phone ?? undefined,
        website: target.company_website ?? undefined,
        billing_city: target.city ?? undefined,
        billing_country: target.country ?? undefined,
        employees: target.employees ?? undefined,
        description: target.description ?? undefined,
      }, tx);

      const contact = namesPerson ? await createContact(user, {
        first_name: lastName ? firstName || undefined : undefined,
        last_name: (lastName || firstName) as string,
        email: target.email ?? undefined,
        personal_email: target.personal_email ?? undefined,
        mobile_phone: target.mobile_phone ?? undefined,
        office_phone: target.office_phone ?? undefined,
        position: target.position ?? undefined,
        social_linkedin: target.social_linkedin ?? undefined,
        social_twitter: target.social_x ?? undefined,
        social_instagram: target.social_instagram ?? undefined,
        social_facebook: target.social_facebook ?? undefined,
        accountsIDs: account.id,
      }, tx) : null;

      await tx.db.crm_Targets.update({
        where: { id: targetId },
        data: {
          converted_at: new Date(),
          converted_account_id: account.id,
          converted_contact_id: contact?.id ?? null,
          updatedBy: user.id,
        },
      });

      return { account, contact };
    });

    revalidatePath("/[locale]/(routes)/campaigns/targets", "page");
    revalidatePath("/[locale]/(routes)/crm/accounts", "page");

    return { accountId: account.id, contactId: contact?.id ?? null };
  } catch (error) {
    console.error("[convertTarget] Error:", error);
    return { error: "Failed to convert target" };
  }
}
