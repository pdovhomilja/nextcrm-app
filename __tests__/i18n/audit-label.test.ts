import fs from "node:fs";
import path from "node:path";
import { createTranslator } from "next-intl";
import { Prisma, crm_AuditLog_Action } from "@prisma/client";
import { auditLabel } from "@/lib/audit-label";
import type { AuditEntityType } from "@/lib/audit-log";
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

  it.each([["__proto__", "Proto"], ["constructor", "Constructor"], ["name.length", "Name.length"], ["name.0", "Name.0"], ["", ""]])(
    "shows the odd field name %p in readable words",
    (key, text) => expect(auditLabel(translator("en"), "field", key)).toBe(text),
  );
});

// The model whose fields the log records for an entity type; null when an action writes the fields by hand.
// The compiler asks for a new entity type here.
const MODELS = {
  account: "crm_Accounts",
  contact: "crm_Contacts",
  lead: "crm_Leads",
  opportunity: "crm_Opportunities",
  contract: "crm_Contracts",
  product: "crm_Products",
  account_product: "crm_AccountProducts",
  opportunity_line_item: "crm_OpportunityLineItems",
  contract_line_item: "crm_ContractLineItems",
  plugin: null,
  price_list: "crm_PriceLists",
  price_list_rule: "crm_PriceListRules",
  product_category: "crm_ProductCategories",
  order: "crm_Orders",
  user: null,
  target: "crm_Targets",
  target_list: "crm_TargetLists",
} satisfies Record<AuditEntityType, Prisma.ModelName | null>;

// The log stores these names as text, so i18n:check does not see a missing label.
describe("labels of what the log records", () => {
  const snake = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  const unlabelled = (names: string[], labels: object) => names.filter((name) => !Object.keys(labels).includes(snake(name)));

  it("every action", () => expect(unlabelled(Object.values(crm_AuditLog_Action), en.AuditLog.action)).toEqual([]));

  it("every entity type", () => expect(unlabelled(Object.keys(MODELS), en.AuditLog.entity)).toEqual([]));

  // diffObjects never records these.
  const INTERNAL = ["id", "updatedAt", "updatedBy", "createdAt", "createdBy", "created_on", "cratedAt", "v", "deletedAt", "deletedBy"];

  it.each(Object.values(MODELS).filter((name) => name !== null))("every field of %s", (name) => {
    const model = Prisma.dmmf.datamodel.models.find((m) => m.name === name);
    const fields = model!.fields.filter((f) => f.kind !== "object" && !INTERNAL.includes(f.name)).map((f) => f.name);
    expect(fields.length).toBeGreaterThan(0);
    expect(unlabelled(fields, en.AuditLog.field)).toEqual([]);
  });

  it("every field written by hand as { field: \"name\", old: ... }", () => {
    const files = ["actions", "app", "inngest", "lib"].flatMap((dir) => fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).map((file) => path.join(dir, file)));
    const source = files.filter((file) => /\.tsx?$/.test(file) && !file.includes("__tests__")).map((file) => fs.readFileSync(file, "utf8")).join("\n");
    const fields = Array.from(source.matchAll(/field: "(\w+)",\s*old:/g), (match) => match[1]);
    expect(fields).toEqual(expect.arrayContaining(["invitedBy", "close_reason"]));
    expect(unlabelled(fields, en.AuditLog.field)).toEqual([]);
  });
});
