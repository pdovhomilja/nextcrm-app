/**
 * The Nano plugin in the app, on a real Postgres: the lock, the store, the settings and the payments are the real ones.
 * Only the session, the node, the price source and the mail are replaced. DB-backed: CI runs it in the integration job.
 */
const session = { id: "" };
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: session })) }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("next-intl/server", () => ({ getLocale: jest.fn(async () => "en") }));
jest.mock("@/lib/plugins/notify", () => ({ sendPluginNotification: jest.fn() }));
let mockNode: FakeNode;
jest.mock("@/lib/plugins/http", () => ({ createHttp: () => ({ fetch: (url: string, init: RequestInit) => mockNode.fetch(url, init) }) }));

import { randomUUID } from "node:crypto";
import { runPluginInvoiceActionAction } from "@/app/[locale]/(routes)/p/_actions/page-actions";
import { runIfEnabled } from "@/lib/plugins/inngest";
import { sendPluginNotification } from "@/lib/plugins/notify";
import { findPlugin } from "@/lib/plugins/registry";
import { encryptSecrets } from "@/lib/plugins/settings";
import { invalidatePluginCache } from "@/lib/plugins/state";
import { prismadb } from "@/lib/prisma";
import { FakeNode, hash } from "@/plugins/nano-payments/__tests__/fake-node";
import { ACCOUNT, NODE_URL } from "@/plugins/nano-payments/__tests__/helpers";

const PLUGIN = "nano-payments";
const plugin = findPlugin(PLUGIN)!;
// Set here: an undefined id in the cleanup would delete the rows of everyone
const accountId = randomUUID();
const userId = randomUUID();
let installed = false;

beforeAll(async () => {
  if (await prismadb.installedPlugin.findUnique({ where: { id: PLUGIN } })) throw new Error("The plugin is installed in this database. Use an empty one: this suite deletes its data.");
  session.id = userId;
  await prismadb.users.create({ data: { id: userId, email: `${userId}@example.com`, role: "admin" } });
  await prismadb.crm_Accounts.create({ data: { id: accountId, v: 0, name: accountId } });
  await prismadb.currency.createMany({ data: [{ code: "EUR", name: "Euro", symbol: "€" }], skipDuplicates: true });
  await prismadb.installedPlugin.create({
    data: {
      id: PLUGIN, version: plugin.definition.version, status: "ENABLED", settings: { enabled: true, account: ACCOUNT, quoteMinutes: 60 },
      secrets: encryptSecrets({ nodeUrl: NODE_URL }), installedBy: userId,
    },
  });
  installed = true;
  invalidatePluginCache();
});

beforeEach(async () => {
  mockNode = new FakeNode();
  jest.mocked(sendPluginNotification).mockClear();
  await prismadb.pluginData.deleteMany({ where: { pluginId: PLUGIN } });
});

afterAll(async () => {
  if (installed) {
    await prismadb.pluginData.deleteMany({ where: { pluginId: PLUGIN } });
    await prismadb.pluginLog.deleteMany({ where: { pluginId: PLUGIN } });
    await prismadb.installedPlugin.deleteMany({ where: { id: PLUGIN } });
  }
  await prismadb.invoice_Payments.deleteMany({ where: { invoice: { accountId } } });
  await prismadb.invoice_Activity.deleteMany({ where: { invoice: { accountId } } });
  await prismadb.invoices.deleteMany({ where: { accountId } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: accountId } });
  await prismadb.users.deleteMany({ where: { id: userId } });
  await prismadb.$disconnect();
});

const newInvoice = async (data: object = {}) =>
  (await prismadb.invoices.create({
    data: { createdBy: userId, accountId, number: `NP-${randomUUID()}`, currency: "EUR", grandTotal: 1210, balanceDue: 1210, status: "SENT", ...data },
  })).id;
const click = (invoiceId: string) => runPluginInvoiceActionAction(PLUGIN, "create-quote", invoiceId, {});
const check = () => runIfEnabled(plugin, (ctx) => plugin.definition.extensions.crons[0].handler(ctx));
const payments = (invoiceId: string) => prismadb.invoice_Payments.findMany({ where: { invoiceId } });
const quoteOf = async (invoiceId: string) => {
  const rows = await prismadb.pluginData.findMany({ where: { pluginId: PLUGIN, key: { startsWith: `quote:${invoiceId}:` } } });
  return rows.map((r) => r.value as { raw: string; amount: string });
};

it("ten clicks at once make one quote", async () => {
  const invoiceId = await newInvoice();
  const answers = await Promise.all(Array.from({ length: 10 }, () => click(invoiceId)));
  expect(answers.filter((a) => a.message?.startsWith("Quoted at"))).toHaveLength(1);
  expect(await quoteOf(invoiceId)).toHaveLength(1);
});

it("quotes the total less the credit notes, and the payment lands on the invoice once", async () => {
  const invoiceId = await newInvoice();
  await newInvoice({ type: "CREDIT_NOTE", grandTotal: 210.55, originalInvoiceId: invoiceId, status: "ISSUED" });
  expect(await click(invoiceId)).toEqual({ ok: true, message: "Quoted at 1249.312501 XNO" });
  const [quote] = await quoteOf(invoiceId);
  expect(quote.amount).toBe("999.45");
  mockNode.send(hash(1), BigInt(quote.raw), ACCOUNT);
  await Promise.all([check(), check(), check()]);
  mockNode.pocket(hash(1));
  await check();
  const [payment, ...more] = await payments(invoiceId);
  expect(more).toEqual([]);
  expect(payment).toMatchObject({ pluginId: PLUGIN, externalId: hash(1), method: "Nano (XNO)", createdBy: null });
  expect(Number(payment.amount)).toBe(999.45);
  expect(sendPluginNotification).not.toHaveBeenCalled();
});

it("a payment for an invoice that was cancelled in the meantime is reported, not recorded", async () => {
  const invoiceId = await newInvoice();
  await click(invoiceId);
  const [quote] = await quoteOf(invoiceId);
  mockNode.send(hash(2), BigInt(quote.raw), ACCOUNT);
  await prismadb.invoices.update({ where: { id: invoiceId }, data: { status: "CANCELLED" } });
  await check();
  await check();
  expect(await payments(invoiceId)).toEqual([]);
  expect(sendPluginNotification).toHaveBeenCalledTimes(1);
  expect(sendPluginNotification).toHaveBeenCalledWith(PLUGIN, expect.objectContaining({ roles: ["admin"], text: expect.stringContaining("the invoice takes no payment") }));
});

it("the node URL is stored encrypted and is in no log or stored value", async () => {
  await click(await newInvoice());
  mockNode.down = true;
  await check();
  await new Promise((resolve) => setTimeout(resolve, 200)); // the log is written in the background
  const stored = JSON.stringify([
    await prismadb.pluginLog.findMany({ where: { pluginId: PLUGIN } }), await prismadb.pluginData.findMany({ where: { pluginId: PLUGIN } }),
    await prismadb.installedPlugin.findUnique({ where: { id: PLUGIN } }), jest.mocked(sendPluginNotification).mock.calls,
  ]);
  expect(stored).toContain("the Nano node answered 502");
  expect(stored).not.toContain("node.example.com");
});
