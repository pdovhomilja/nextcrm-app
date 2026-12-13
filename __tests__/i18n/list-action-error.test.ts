jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/plugins/action-errors", () => ({ pluginRuleErrorMessage: async () => null }));
jest.mock("@/lib/authz", () => ({ requireAuthenticated: async () => ({ id: "u1" }), AuthenticationError: class extends Error {} }));

import fs from "node:fs";
import { createTranslator } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";
import { CAMPAIGN_LOCKED_MESSAGE } from "@/lib/campaigns/approval-lock";
import { runAccountAction } from "@/actions/crm/accounts/run";
import { runContactAction } from "@/actions/crm/contacts/run";
import { runLeadAction } from "@/actions/crm/leads/run";
import { runContractAction } from "@/actions/crm/contracts/run";
import { runProductAction } from "@/actions/crm/products/run";
import { runOpportunityAction } from "@/actions/crm/opportunities/run";
import { runTargetAction } from "@/actions/crm/targets/run";
import { runTargetListAction } from "@/actions/crm/target-lists/run";
import ar from "@/locales/ar.json";
import cz from "@/locales/cz.json";
import de from "@/locales/de.json";
import en from "@/locales/en.json";
import nb from "@/locales/nb.json";
import uk from "@/locales/uk.json";

const t = (locale: "en" | "cz") => {
  const translate = createTranslator({ locale, messages: { en, cz }[locale] as never, namespace: "DataTable" as never });
  return translate as unknown as Parameters<typeof listErrorText>[0];
};
// Known to the map: Czech shows a translation, English keeps the server's own words.
const expectTranslated = (message: string) => {
  expect(listErrorText(t("en"), message)).toBe(message);
  expect(listErrorText(t("cz"), message)).not.toBe(message);
};
const fails = async (): Promise<never> => { throw new Error("db down"); };

// Messages no list can trigger: they need a call without an id or with an unknown value.
const UNREACHABLE = / is required$|^Invalid |^Approval is already pending|^This deal is already approved/;
const ACTION_FILES = [
  ...["activate-user", "deactivate-user", "delete-user", "revoke-api-tokens", "set-role"].map((f) => `actions/admin/users/${f}.ts`),
  "actions/campaigns/delete-campaign.ts",
  "actions/campaigns/templates/delete-template.ts",
  "actions/crm/opportunities/approval.ts",
];

describe("listErrorText", () => {
  it.each(ACTION_FILES)("translates every error a list can get from %s", (file) => {
    const messages = Array.from(fs.readFileSync(file, "utf8").matchAll(/error: "([^"]+)"/g)).map((m) => m[1]).filter((m) => !UNREACHABLE.test(m));
    expect(messages.length).toBeGreaterThan(1);
    messages.forEach(expectTranslated);
  });

  it.each([
    ["account", () => runAccountAction({ verb: "delete" }, fails)],
    ["contact", () => runContactAction({ verb: "delete" }, fails)],
    ["lead", () => runLeadAction({ verb: "delete" }, fails)],
    ["opportunity", () => runOpportunityAction({ verb: "delete" }, fails)],
    ["product", () => runProductAction({ verb: "delete" }, fails)],
    ["target", () => runTargetAction({ verb: "delete" }, fails)],
    ["target list (delete)", () => runTargetListAction({ verb: "delete" }, fails)],
    ["target list (create)", () => runTargetListAction({ verb: "create" }, fails)],
  ])("translates the failure of the %s action", async (_name, run) => {
    jest.spyOn(console, "log").mockImplementation(() => {});
    expectTranslated((await run()).error as string);
  });

  it("translates the contract errors, whose English names the action", async () => {
    jest.spyOn(console, "log").mockImplementation(() => {});
    const failed = (await runContractAction({ verb: "delete" }, fails)).error as string;
    expect(listErrorText(t("en"), failed)).toBe("Failed to delete contract");
    expect(listErrorText(t("cz"), failed)).toBe("Smlouvu se nepodařilo smazat");
    expect(listErrorText(t("cz"), "User not logged in.")).toBe(cz.DataTable.errors.unauthorized);
  });

  it("says not found for a product someone else deleted", () => {
    expect(listErrorText(t("cz"), "Product not found")).toBe(cz.DataTable.errors.notFound);
  });

  it("translates the lock message of a campaign in use", () => expectTranslated(CAMPAIGN_LOCKED_MESSAGE));

  it("has the lock message in every locale", () => {
    const texts = [en, cz, de, nb, uk, ar].map((messages) => messages.DataTable.errors.campaignLocked);
    expect(new Set(texts).size).toBe(6);
    expect(texts.every(Boolean)).toBe(true);
  });

  it("shows a message it does not know, such as a plugin rule, as it is", () => {
    expect(listErrorText(t("cz"), "Účet má otevřené faktury")).toBe("Účet má otevřené faktury");
  });
});
