import { createTranslator } from "next-intl";
import { Prisma, crm_AuditLog_Action } from "@prisma/client";
import { auditLabel } from "@/lib/audit-label";
import { intlLocale } from "@/i18n/intl-locale";
import cz from "@/locales/cz.json";
import en from "@/locales/en.json";

const translator = (locale: "en" | "cz") =>
  createTranslator({ locale: intlLocale(locale), messages: { en, cz }[locale] as never, namespace: "AuditLog" as never }) as unknown as Parameters<typeof auditLabel>[0];

describe("auditLabel", () => {
  it("translates actions, entity types and fields", () => {
    expect(auditLabel(translator("cz"), "action", "relation_added")).toBe("Přidána vazba");
    expect(auditLabel(translator("cz"), "entity", "target_list")).toBe("Seznam cílových osob");
    expect(auditLabel(translator("cz"), "field", "billing_city")).toBe("Fakturační město");
  });

  it("uses one label for both spellings of a field", () => {
    expect(auditLabel(translator("cz"), "field", "firstName")).toBe("Jméno");
    expect(auditLabel(translator("cz"), "field", "first_name")).toBe("Jméno");
  });

  it("shows a key without a label in readable words", () => {
    expect(auditLabel(translator("cz"), "field", "number_of_boats")).toBe("Number of boats");
    expect(auditLabel(translator("cz"), "field", "someNewField")).toBe("Some new field");
    expect(auditLabel(translator("en"), "entity", "some_new_thing")).toBe("Some new thing");
    expect(auditLabel(translator("en"), "action", "merged")).toBe("Merged");
  });
});

// The log stores model fields by name, so neither the compiler nor i18n:check sees a missing label.
describe("labels of what the log records", () => {
  const unlabelled = (kind: "action" | "entity" | "field", keys: string[]) => {
    const has: string[] = [];
    const t = Object.assign(() => "label", { has: (key: string) => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en.AuditLog) !== undefined });
    keys.forEach((key) => { if (auditLabel(t, kind, key) !== "label") has.push(key); });
    return has;
  };

  it("every action", () => expect(unlabelled("action", Object.values(crm_AuditLog_Action))).toEqual([]));

  it("every entity type", () =>
    expect(unlabelled("entity", [
      "account", "contact", "lead", "opportunity", "contract", "product", "account_product", "opportunity_line_item", "contract_line_item",
      "plugin", "price_list", "price_list_rule", "product_category", "order", "user", "target", "target_list",
    ])).toEqual([]));

  // diffObjects never records these.
  const INTERNAL = ["id", "updatedAt", "updatedBy", "createdAt", "createdBy", "created_on", "cratedAt", "v", "deletedAt", "deletedBy"];

  it.each([
    "crm_Accounts", "crm_Contacts", "crm_Leads", "crm_Opportunities", "crm_Contracts", "crm_Products", "crm_Targets", "crm_TargetLists",
    "crm_AccountProducts", "crm_OpportunityLineItems", "crm_ContractLineItems", "crm_PriceLists", "crm_PriceListRules", "crm_ProductCategories", "crm_Orders",
  ])("every field of %s", (name) => {
    const model = Prisma.dmmf.datamodel.models.find((m) => m.name === name);
    const fields = model!.fields.filter((f) => f.kind !== "object" && !INTERNAL.includes(f.name)).map((f) => f.name);
    expect(fields.length).toBeGreaterThan(0);
    expect(unlabelled("field", fields)).toEqual([]);
  });

  it("every field an action adds by hand", () =>
    expect(unlabelled("field", ["plugin", "targets", "partnerUserId", "partnerAccountId", "web_form", "remote_form", "role", "invitedBy", "approval_status", "approval_note", "lines", "count", "close_reason", "source", "status"])).toEqual([]));
});
