import type en from "@/locales/en.json";

type ListErrorKey = keyof typeof en.DataTable.errors;

const KEY_BY_MESSAGE = new Map<string, ListErrorKey>([
  ["Unauthorized", "unauthorized"],
  ["Forbidden", "forbidden"],
  ["Not found", "notFound"],
  ["Failed to delete account", "deleteAccount"],
  ["Failed to delete contact", "deleteContact"],
  ["Failed to delete lead", "deleteLead"],
  ["Failed to delete opportunity", "deleteOpportunity"],
  ["Failed to update opportunity", "updateOpportunity"],
  ["Only an active deal can be marked as won.", "dealNotActive"],
  ["A deal cannot be marked as won while its quote is waiting for approval or was rejected.", "dealQuoteNotApproved"],
  ["Failed to delete product", "deleteProduct"],
  ["Product not found", "notFound"],
  ["User not logged in.", "unauthorized"],
  ["Something went wrong while trying to run DeleteContract action. Please try again.", "deleteContract"],
  ["Failed to delete target", "deleteTarget"],
  ["Failed to create target list", "createTargetList"],
  ["Failed to delete target list", "deleteTargetList"],
  ["Used by a campaign that is scheduled, sending or paused, or still has follow-ups to send: only a manager or admin can change it", "campaignLocked"],
  ["Cannot delete a campaign that is currently sending", "campaignSending"],
  ["Opportunity not found", "opportunityNotFound"],
  ["This deal has no pending approval request.", "noPendingApproval"],
  ["Approval is already pending for this deal.", "approvalPending"],
  ["This deal is already approved.", "alreadyApproved"],
  ["Only an active deal can be sent for approval.", "approvalNotActive"],
  ["Failed to activate user", "activateUser"],
  ["Cannot deactivate yourself", "deactivateSelf"],
  ["Failed to deactivate user", "deactivateUser"],
  ["Cannot delete yourself", "deleteSelf"],
  ["Failed to delete user", "deleteUser"],
  ["Failed to revoke API tokens", "revokeTokens"],
  ["Cannot remove your own admin role", "removeOwnAdminRole"],
  ["Failed to update user role", "updateRole"],
  ["Failed to delete project", "deleteProject"],
  ["Failed to delete activity", "deleteActivity"],
  ["Missing project ID", "missingProjectId"],
  ["Failed to watch project", "watchProject"],
  ["Failed to unwatch project", "unwatchProject"],
  ["Failed to delete task", "deleteTask"],
  ["Task not found", "taskNotFound"],
  ["CRM task not found", "crmTaskNotFound"],
  ["Failed to assign document to task", "assignDocument"],
  ["Failed to disconnect document from task", "disconnectDocument"],
  ["Failed to assign document to CRM task", "assignDocumentCrm"],
  ["Failed to disconnect document from CRM task", "disconnectDocumentCrm"],
  ["Failed to add targets to list", "addTargets"],
  ["Failed to remove target from list", "removeTarget"],
  ["Contact not found", "contactNotFound"],
  ["Contact has no email. Add an email to enable enrichment.", "contactNoEmail"],
  ["Enrichment limit reached. Try again later.", "enrichmentLimit"],
  ["Maximum 30 fields per request, with names up to 100 and descriptions up to 500 characters", "enrichmentFields"],
  ["Maximum 100 contacts per batch", "maxContacts"],
  ["Maximum 100 targets per batch", "maxTargets"],
  ["E2B_API_KEY is not set on the server; bulk target enrichment needs it.", "enrichmentKey"],
  ["No valid fields to update", "noValidFields"],
  ["name or email required", "nameOrEmail"],
  ["Failed to restore account", "restoreAccount"],
  ["Failed to restore contact", "restoreContact"],
  ["Failed to restore lead", "restoreLead"],
  ["Failed to restore opportunity", "restoreOpportunity"],
  ["Failed to restore contract", "restoreContract"],
  ["Failed to restore product", "restoreProduct"],
  ["Failed to restore target", "restoreTarget"],
  ["Failed to restore target list", "restoreTargetList"],
  ["User not found", "userNotFound"],
  ["User is not a partner", "userNotPartner"],
  ["Account not found", "accountNotFound"],
  ["Target not found", "targetNotFound"],
  ["Target needs a company name or last name to convert", "convertNeedsName"],
  ["Failed to convert target", "convertTarget"],
  ["Failed to convert lead", "convertLead"],
  ["Failed to create project", "createProject"],
  ["Failed to update project", "updateProject"],
  ["Flag the account as a case-study candidate first.", "caseStudyNeedsCandidate"],
  ["Failed to update account partner", "updateAccountPartner"],
  ["Failed to cancel assignment", "cancelAssignment"],
  ["Failed to create section", "createSection"],
  ["No section found", "noSection"],
  ["Failed to create task", "createTask"],
  ["Missing one of the task data", "taskMissingData"],
  ["Only active products can be assigned to accounts", "productNotActive"],
  ["This product is already assigned to this account with an active or pending status", "productAlreadyAssigned"],
  ["End date must be after start date", "endBeforeStart"],
  ["Renewal date must be after start date", "renewalBeforeStart"],
  ["Failed to assign product to account", "assignProduct"],
  ["Failed to update task", "updateTask"],
  ["Failed to create activity", "createActivity"],
  ["Failed to update activity", "updateActivity"],
  ["Failed to update partner account", "partnerAccount"],
  ["Maximum 10 active tokens allowed per user", "maxTokens"],
  ["Unsupported IMAP port", "unsupportedImapPort"],
  ["Connection timed out", "mailTimeout"],
  ["Connection timed out. Check the host and port.", "mailTimeoutCheck"],
  ["Authentication failed. Check the username and password.", "mailAuth"],
  ["TLS error. Check the SSL setting for this port.", "mailTls"],
  ["Could not connect to the mail server.", "mailConnect"],
  ["Could not complete the connection to the mail server.", "mailIncomplete"],
  ["Missing task ID", "missingTaskId"],
  ["Missing comment", "missingComment"],
  ["taskId is required", "missingTaskId"],
  ["comment is required", "missingComment"],
  ["Task section not found", "taskSectionNotFound"],
  ["Failed to add comment", "addComment"],
  ["Missing section ID", "missingSectionId"],
  ["Failed to delete section", "deleteSection"],
  ["Line item not found", "lineItemNotFound"],
  ["Contract not found", "contractNotFound"],
  ["Percentage discount cannot exceed 100%", "discountOver100"],
  ["Failed to add line item", "addLineItem"],
  ["Failed to update line item", "updateLineItem"],
  ["Failed to remove line item", "removeLineItem"],
  ["Invalid input", "invalidInput"],
  ["Please fix the highlighted fields", "fixFields"],
  ["Failed to create opportunity from target", "createDealFromTarget"],
  ["Campaign has no first step (step 0)", "campaignNoFirstStep"],
  ["No OpenAI API key configured. Add one in Profile → LLMs.", "noOpenAiKey"],
  ["Invalid values — all fields must be whole days in range.", "funnelInvalid"],
  ["Save the API token first.", "calendlyNoToken"],
]);

type ListTranslator = (key: `errors.${ListErrorKey}`, values?: Record<string, string>) => string;

// The messages with a variable part: the bulk enrichment route adds the field names, the campaign send its status.
const UNKNOWN_FIELDS = "Unknown fields: ";
const SEND_STATUS = "Cannot send campaign in status: ";

/**
 * The text to show for an error a list action returned. The actions answer in English; plugin rules answer
 * in the user's language already, so a message that is not in the map is shown as it is.
 * `t` is the translator of the `DataTable` namespace.
 */
export function listErrorText(t: ListTranslator, message: string): string {
  if (message.startsWith(UNKNOWN_FIELDS)) return t("errors.unknownFields", { fields: message.slice(UNKNOWN_FIELDS.length) });
  if (message.startsWith(SEND_STATUS)) return t("errors.campaignSendStatus", { status: message.slice(SEND_STATUS.length) });
  const key = KEY_BY_MESSAGE.get(message);
  return key ? t(`errors.${key}`) : message;
}

/** The translated text of a message the map knows; any other message (a provider's own text) gives `fallback`. */
export function mappedErrorText(t: ListTranslator, message: string, fallback: string): string {
  const mapped = message.startsWith(UNKNOWN_FIELDS) || message.startsWith(SEND_STATUS) || KEY_BY_MESSAGE.has(message);
  return mapped ? listErrorText(t, message) : fallback;
}

/** The text to show for a failed API response. The routes answer with `{ error }` as JSON or with plain text. */
export async function responseErrorText(t: ListTranslator, res: Response, fallback: string): Promise<string> {
  if (res.status >= 500) return fallback;
  let message = await res.text();
  try {
    message = JSON.parse(message).error;
  } catch {
    // plain text
  }
  return message ? listErrorText(t, message) : fallback;
}
