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
  ["Failed to delete product", "deleteProduct"],
  ["Product not found", "notFound"],
  ["User not logged in.", "unauthorized"],
  ["Something went wrong while trying to run DeleteContract action. Please try again.", "deleteContract"],
  ["Failed to delete target", "deleteTarget"],
  ["Failed to create target list", "createTargetList"],
  ["Failed to delete target list", "deleteTargetList"],
  ["Used by a scheduled, sending or paused campaign: only a manager or admin can change it", "campaignLocked"],
  ["Cannot delete a campaign that is currently sending", "campaignSending"],
  ["Opportunity not found", "opportunityNotFound"],
  ["This deal has no pending approval request.", "noPendingApproval"],
  ["Failed to activate user", "activateUser"],
  ["Cannot deactivate yourself", "deactivateSelf"],
  ["Failed to deactivate user", "deactivateUser"],
  ["Cannot delete yourself", "deleteSelf"],
  ["Failed to delete user", "deleteUser"],
  ["Failed to revoke API tokens", "revokeTokens"],
  ["Cannot remove your own admin role", "removeOwnAdminRole"],
  ["Failed to update user role", "updateRole"],
]);

/**
 * The text to show for an error a list action returned. The actions answer in English; plugin rules answer
 * in the user's language already, so a message that is not in the map is shown as it is.
 * `t` is the translator of the `DataTable` namespace.
 */
export function listErrorText(t: (key: `errors.${ListErrorKey}`) => string, message: string): string {
  const key = KEY_BY_MESSAGE.get(message);
  return key ? t(`errors.${key}`) : message;
}
