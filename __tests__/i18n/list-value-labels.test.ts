jest.mock("@/actions/campaigns/delete-campaign", () => ({ deleteCampaign: jest.fn() }));

import en from "@/locales/en.json";
import { STATUS_OPTIONS } from "@/app/[locale]/(routes)/campaigns/components/CampaignsView";
import { roles, statuses as userStatuses } from "@/app/[locale]/(routes)/admin/users/table-data/data";
import { statuses as accountStatuses } from "@/app/[locale]/(routes)/crm/accounts/table-data/data";
import { statuses as contractStatuses } from "@/app/[locale]/(routes)/crm/contracts/table-data/data";
import { statuses as opportunityStatuses } from "@/app/[locale]/(routes)/crm/opportunities/table-data/data";
import { productStatuses, productTypes } from "@/app/[locale]/(routes)/crm/products/table-data/data";
import { documentSystemTypes, processingStatuses } from "@/app/[locale]/(routes)/documents/data/data";
import * as accountTasks from "@/app/[locale]/(routes)/crm/accounts/[accountId]/tasks-data-table/data/data";
import * as crmTaskDocuments from "@/app/[locale]/(routes)/crm/tasks/viewtask/[taskId]/data/data";
import { visibility } from "@/app/[locale]/(routes)/projects/data/data";
import * as tasks from "@/app/[locale]/(routes)/projects/tasks/data/data";
import * as taskDocuments from "@/app/[locale]/(routes)/projects/tasks/viewtask/[taskId]/data/data";
import { APP_ROLES } from "@/lib/authz/roles";
import { CONTACT_PRESET_FIELDS } from "@/lib/enrichment/presets/contact-fields";
import { fieldLabel, fieldLabelKey } from "@/lib/enrichment/presets/field-label";
import { ALL_TARGET_PRESET_FIELDS } from "@/lib/enrichment/presets/target-fields";
import { STAGE_KINDS } from "@/lib/crm/stage-kinds";
import { ExchangeRateSource, Invoice_Status, crm_Activity_Type, crm_Enrichment_Status } from "@prisma/client";
import { REPORT_CATEGORIES } from "@/actions/reports/types";
import { CHART_SERIES } from "@/components/reports/ReportChart";

const values = (options: { value: string }[]) => options.map((o) => o.value);

// The lists build these keys from the stored value, so neither the compiler nor i18n:check sees a missing one.
it.each<[string, string[], object]>([
  ["user status", values(userStatuses), en.AdminPage.users.status],
  ["user role", values(roles), en.ProfilePage.hero.roles],
  ["user role in a cell", [...APP_ROLES], en.AdminPage.users.roleValues],
  ["campaign status", STATUS_OPTIONS.filter((s) => s !== "All"), en.CampaignsPage.status],
  ["account status", values(accountStatuses), en.CrmPage.accounts.status],
  ["contract status", values(contractStatuses), en.CrmPage.contracts.status],
  ["opportunity status", values(opportunityStatuses), en.CrmPage.opportunities.status],
  ["product type", values(productTypes), en.ProductsPage.type],
  ["product status", values(productStatuses), en.ProductsPage.status],
  ["project visibility", values(visibility), en.ProjectsPage.newProject],
  ...[tasks, taskDocuments, accountTasks, crmTaskDocuments].flatMap((data, i): [string, string[], object][] => [
    [`task status (table ${i + 1})`, values(data.statuses), en.ProjectsPage.tasks.status],
    [`task priority (table ${i + 1})`, values(data.priorities), en.Common],
    [`task label (table ${i + 1})`, values(data.labels), en.ProjectsPage.tasks.label],
  ]),
  ["document type", values(documentSystemTypes), en.DocumentsPage.type],
  ["document status", values(processingStatuses), en.DocumentsPage.status],
  ["invoice status", Object.values(Invoice_Status), en.InvoicesPage.status],
  ["sales stage automation", [...STAGE_KINDS], en.AdminPage.crmSettings.stageKinds],
  ["exchange rate source", Object.values(ExchangeRateSource), en.AdminPage.currencies.rates.sources],
  ["activity type in a report", Object.values(crm_Activity_Type), en.ReportsPage.activityTypes],
  ["report category", REPORT_CATEGORIES, en.ReportsPage.categories],
  ["chart series", [...CHART_SERIES], en.ReportsPage.charts.series],
  ["enrichment status", Object.values(crm_Enrichment_Status), en.Enrichment.status],
  ["enrichment field", [...CONTACT_PRESET_FIELDS, ...ALL_TARGET_PRESET_FIELDS].map(fieldLabelKey), en.Enrichment.field],
])("every %s has a label", (_name, stored, labels) => {
  expect(stored.length).toBeGreaterThan(0);
  expect(stored.filter((value) => !(value in labels))).toEqual([]);
});

it("labels a stored field name and shows the name of a custom field", () => {
  const t = (key: string) => en.Enrichment.field[key.replace("field.", "") as keyof typeof en.Enrichment.field];
  expect(fieldLabel(t, CONTACT_PRESET_FIELDS, "position")).toBe("Position / Job Title");
  expect(fieldLabel(t, CONTACT_PRESET_FIELDS, "description")).toBe("Company Description");
  expect(fieldLabel(t, ALL_TARGET_PRESET_FIELDS, "description")).toBe("Description");
  expect(fieldLabel(t, CONTACT_PRESET_FIELDS, "number_of_boats")).toBe("number of boats");
});
