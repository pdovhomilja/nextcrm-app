jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/plugins/action-errors", () => ({ pluginRuleErrorMessage: async () => null }));
jest.mock("@/lib/authz", () => ({ requireAuthenticated: async () => ({ id: "u1" }), AuthenticationError: class extends Error {} }));

import fs from "node:fs";
import { createTranslator } from "next-intl";
import { listErrorText, mappedErrorText, responseErrorText } from "@/lib/list-action-error";
import { CAMPAIGN_LOCKED_MESSAGE } from "@/lib/campaigns/approval-lock";
import { runAccountAction } from "@/actions/crm/accounts/run";
import { runContactAction } from "@/actions/crm/contacts/run";
import { runLeadAction } from "@/actions/crm/leads/run";
import { runContractAction } from "@/actions/crm/contracts/run";
import { runProductAction } from "@/actions/crm/products/run";
import { runOpportunityAction } from "@/actions/crm/opportunities/run";
import { runTargetAction } from "@/actions/crm/targets/run";
import { runTargetListAction } from "@/actions/crm/target-lists/run";
import { generateApiToken } from "@/lib/api-tokens";
import { classifyMailError } from "@/lib/email/imap-safety";
import { prismadb } from "@/lib/prisma";
import ar from "@/locales/ar.json";
import { intlLocale } from "@/i18n/intl-locale";
import cz from "@/locales/cz.json";
import de from "@/locales/de.json";
import en from "@/locales/en.json";
import nb from "@/locales/nb.json";
import sv from "@/locales/sv.json";
import hu from "@/locales/hu.json";
import { routing } from "@/i18n/routing";
import uk from "@/locales/uk.json";

const t = (locale: "en" | "cz") => {
  const translate = createTranslator({ locale: intlLocale(locale), messages: { en, cz }[locale] as never, namespace: "DataTable" as never });
  return translate as unknown as Parameters<typeof listErrorText>[0];
};
// Known to the map: Czech shows a translation, English keeps the server's own words.
const expectTranslated = (message: string) => {
  expect(listErrorText(t("en"), message)).toBe(message);
  expect(listErrorText(t("cz"), message)).not.toBe(message);
};
const fails = async (): Promise<never> => { throw new Error("db down"); };

// Messages no list can show: they need a call without an id or with an unknown value.
// NO_API_KEY is a code; the dialogs answer it with their own text. The API tokens card ignores a failed load or revoke.
const UNREACHABLE =
  / is required$|^Invalid |^Missing |^Approval is already pending|^This deal is already approved|must be a non-empty array$|^sessionId required$|^Cancelled by user$|^Failed to fetch tokens$|^Not found or unauthorized$/;
const ACTION_FILES = [
  ...["activate-user", "deactivate-user", "delete-user", "revoke-api-tokens", "set-partner-account", "set-role"].map((f) => `actions/admin/users/${f}.ts`),
  "actions/api-tokens.ts",
  "actions/campaigns/delete-campaign.ts",
  "actions/campaigns/templates/delete-template.ts",
  "actions/crm/opportunities/approval.ts",
  "actions/emails/accounts.ts",
  ...["assign-document-to-task", "delete-project", "delete-task", "watch-project", "create-project", "update-project", "create-section", "create-task", "create-task-in-board", "update-task"].map((f) => `actions/projects/${f}.ts`),
  ...["assign-document", "delete-task"].map((f) => `actions/crm/tasks/${f}.ts`),
  "actions/crm/target-lists/remove-target-from-list.ts",
  "actions/crm/targets/convert-target.ts",
  "actions/crm/activities/create-activity.ts",
  "actions/crm/activities/update-activity.ts",
  ...["contacts/enrich", "contacts/enrich-bulk", "targets/enrich-bulk", "targets/[id]/contacts"].map((f) => `app/api/crm/${f}/route.ts`),
];

describe("listErrorText", () => {
  it.each(ACTION_FILES)("translates every error a list can get from %s", (file) => {
    const messages = Array.from(fs.readFileSync(file, "utf8").matchAll(/(?:error: |NextResponse\()(?:"([^"]+)"|`([^`]+)`)/g)).map((m) => m[1] ?? m[2].replace(/\$\{[^}]*\}/g, "x")).filter((m) => m !== "NO_API_KEY" && !UNREACHABLE.test(m));
    expect(messages.length).toBeGreaterThan(0);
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
    ["target list (add targets)", () => runTargetListAction({ verb: "add" }, fails)],
    ["target list (create)", () => runTargetListAction({ verb: "create" }, fails)],
  ])("translates the failure of the %s action", async (_name, run) => {
    jest.spyOn(console, "log").mockImplementation(() => {});
    expectTranslated((await run()).error as string);
  });

  it.each([
    ["account", () => runAccountAction({ verb: "restore" }, fails)],
    ["contact", () => runContactAction({ verb: "restore" }, fails)],
    ["lead", () => runLeadAction({ verb: "restore" }, fails)],
    ["opportunity", () => runOpportunityAction({ verb: "restore" }, fails)],
    ["contract", () => runContractAction({ verb: "restore" }, fails)],
    ["product", () => runProductAction({ verb: "restore" }, fails)],
    ["target", () => runTargetAction({ verb: "restore" }, fails)],
    ["target list", () => runTargetListAction({ verb: "restore" }, fails)],
  ])("translates a failed restore of the %s from the audit log", async (_name, run) => {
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

  it.each(["auth failed", "timed out", "self-signed certificate", "ECONNREFUSED", "unexpected answer"])(
    "translates the answer to the mail server error %s",
    (error) => expectTranslated(classifyMailError(error)),
  );

  it("translates the limit of API tokens", async () => {
    jest.spyOn(prismadb.apiToken, "count").mockResolvedValue(10);
    const error = await generateApiToken("u1", "Demo").catch((e: Error) => e);
    expectTranslated((error as Error).message);
  });

  it("has the lock message in every locale", () => {
    const texts = [en, cz, de, nb, uk, ar, sv, hu].map((messages) => messages.DataTable.errors.campaignLocked);
    expect(new Set(texts).size).toBe(routing.locales.length);
    expect(texts.every(Boolean)).toBe(true);
  });

  it("translates the errors of the campaign wizard and the target conversion", () => {
    ["Invalid input", "Campaign has no first step (step 0)", "Target not found", "Failed to create opportunity from target",
      "No OpenAI API key configured. Add one in Profile → LLMs.", "Cannot send campaign in status: sending"].forEach(expectTranslated);
    expect(listErrorText(t("cz"), "Cannot send campaign in status: sending")).toContain("odesílá se");
  });

  it("gives the fallback only for a message that is not mapped", () => {
    const noKey = "No OpenAI API key configured. Add one in Profile → LLMs.";
    expect(mappedErrorText(t("en"), noKey, "Generation failed")).toBe(noKey);
    expect(mappedErrorText(t("cz"), noKey, "Generation failed")).not.toBe(noKey);
    expect(mappedErrorText(t("cz"), "Provider said boom", "Generation failed")).toBe("Generation failed");
  });

  it("shows a message it does not know, such as a plugin rule, as it is", () => {
    expect(listErrorText(t("cz"), "Účet má otevřené faktury")).toBe("Účet má otevřené faktury");
  });
});

describe("responseErrorText", () => {
  const text = (body: string, status: number) => responseErrorText(t("cz"), new Response(body, { status }), "fallback");

  it("translates the JSON error of the shared auth responses", async () => {
    expect(await text('{"error":"Unauthorized"}', 401)).toBe(cz.DataTable.errors.unauthorized);
    expect(await text('{"error":"Not found"}', 404)).toBe(cz.DataTable.errors.notFound);
  });

  it("translates a plain text error", async () => {
    expect(await text("name or email required", 400)).toBe(cz.DataTable.errors.nameOrEmail);
  });

  it("uses the fallback for a server failure and an empty answer", async () => {
    expect(await text("Internal Server Error", 500)).toBe("fallback");
    expect(await text("", 400)).toBe("fallback");
  });
});
