jest.mock("@/actions/campaigns/delete-campaign", () => ({ deleteCampaign: jest.fn() }));

import en from "@/locales/en.json";
import { STATUS_OPTIONS } from "@/app/[locale]/(routes)/campaigns/components/CampaignsView";
import { roles, statuses as userStatuses } from "@/app/[locale]/(routes)/admin/users/table-data/data";
import { statuses as accountStatuses } from "@/app/[locale]/(routes)/crm/accounts/table-data/data";
import { statuses as contractStatuses } from "@/app/[locale]/(routes)/crm/contracts/table-data/data";
import { statuses as opportunityStatuses } from "@/app/[locale]/(routes)/crm/opportunities/table-data/data";
import { productStatuses, productTypes } from "@/app/[locale]/(routes)/crm/products/table-data/data";
import { APP_ROLES } from "@/lib/authz/roles";

const values = (options: { value: string }[]) => options.map((o) => o.value);

// The lists build these keys from the stored value, so neither the compiler nor i18n:check sees a missing one.
it.each([
  ["user status", values(userStatuses), en.AdminPage.users.status],
  ["user role", values(roles), en.ProfilePage.hero.roles],
  ["user role in a cell", [...APP_ROLES], en.AdminPage.users.roleValues],
  ["campaign status", STATUS_OPTIONS.filter((s) => s !== "All"), en.CampaignsPage.status],
  ["account status", values(accountStatuses), en.CrmPage.accounts.status],
  ["contract status", values(contractStatuses), en.CrmPage.contracts.status],
  ["opportunity status", values(opportunityStatuses), en.CrmPage.opportunities.status],
  ["product type", values(productTypes), en.ProductsPage.type],
  ["product status", values(productStatuses), en.ProductsPage.status],
])("every %s has a label", (_name, stored, labels) => {
  expect(stored.length).toBeGreaterThan(0);
  expect(stored.filter((value) => !(value in labels))).toEqual([]);
});
