/**
 * The Calendly settings, saved and read back on a real Postgres with the real encryption.
 * DB-backed: CI runs it in the integration job.
 */
import { getCalendlySettings, saveCalendlySettings, setCalendlyWebhookUri } from "@/lib/crm/calendar/calendly-settings";
import { prismadb } from "@/lib/prisma";

const mine = { key: { in: ["calendly_api_token", "calendly_signing_key", "calendly_webhook_uri"] } };
let before: Awaited<ReturnType<typeof prismadb.crm_SystemSettings.findMany>>;

beforeAll(async () => {
  before = await prismadb.crm_SystemSettings.findMany({ where: mine });
  await prismadb.crm_SystemSettings.deleteMany({ where: mine });
});
afterAll(async () => {
  await prismadb.crm_SystemSettings.deleteMany({ where: mine });
  await prismadb.crm_SystemSettings.createMany({ data: before });
  await prismadb.$disconnect();
});

it("come back as they were saved, and the secrets are encrypted in the database", async () => {
  expect(await getCalendlySettings()).toEqual({ apiToken: null, signingKey: null, webhookUri: null });

  await saveCalendlySettings({ apiToken: "example-token", signingKey: "example-signing" });
  await setCalendlyWebhookUri("https://api.calendly.com/webhook_subscriptions/W1");
  expect(await getCalendlySettings()).toEqual({
    apiToken: "example-token",
    signingKey: "example-signing",
    webhookUri: "https://api.calendly.com/webhook_subscriptions/W1",
  });
  expect(JSON.stringify(await prismadb.crm_SystemSettings.findMany({ where: mine }))).not.toMatch(/example-(token|signing)/);

  // A field left empty in the form keeps the stored value.
  await saveCalendlySettings({ apiToken: "example-token-2" });
  expect(await getCalendlySettings()).toMatchObject({ apiToken: "example-token-2", signingKey: "example-signing" });
});
