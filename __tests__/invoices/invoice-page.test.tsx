const refresh = jest.fn();
// No jsdom here: the buttons are called as functions, so useState only has to hold its first value.
jest.mock("react", () => ({ ...jest.requireActual("react"), useState: (initial: unknown) => [initial, jest.fn()] }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh }), notFound: jest.fn() }));
jest.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
jest.mock("next-intl/server", () => ({ getLocale: async () => "en", getTranslations: async () => (key: string) => key }));
jest.mock("@/lib/authz", () => ({ requireAuthenticated: jest.fn(async () => ({ id: "u1", role: "admin" })) }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/app/[locale]/(routes)/invoices/data/get-invoices", () => ({ getInvoiceById: jest.fn(), areRemindersOn: jest.fn(async () => false) }));
jest.mock("@/app/[locale]/(routes)/invoices/data/get-schedules", () => ({ getScheduleFrequency: jest.fn(async () => null) }));
jest.mock("@/app/[locale]/(routes)/invoices/[invoiceId]/components/payment-list", () => ({ PaymentList: ({ canDelete }: { canDelete: boolean }) => `delete:${canDelete}` }));
jest.mock("@/app/[locale]/(routes)/invoices/[invoiceId]/components/activity-log", () => ({
  ActivityLog: ({ activities }: { activities: { actor: { name: string } | null }[] }) => `by:${activities.map((a) => a.actor?.name)}`,
}));
jest.mock("@/lib/plugins/registry", () => ({
  findPlugin: (id: string) => (id === "gateway" ? { definition: { name: "Card payments" } } : undefined),
}));
jest.mock("@/lib/plugins/slots", () => ({ getInvoicePanels: jest.fn(async () => []) }));
// The slot is an async component, which renderToStaticMarkup cannot render: its panel is drawn at once
jest.mock("@/lib/plugins/ui/PluginSlot", () => ({ PluginSlot: ({ render }: { render: (ctx: object) => unknown }) => render({}) }));
jest.mock("@/app/[locale]/(routes)/p/_components/PluginPageActionButton", () => ({
  PluginPageActionButton: (props: object) => JSON.stringify(props),
}));
jest.mock("@/app/[locale]/(routes)/invoices/[invoiceId]/components/send-email-dialog", () => ({ SendEmailDialog: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/[invoiceId]/components/add-payment-dialog", () => ({ AddPaymentDialog: () => null }));
jest.mock("@/actions/invoices/issue-invoice", () => ({ issueInvoice: jest.fn() }));
jest.mock("@/actions/invoices/cancel-invoice", () => ({ cancelInvoice: jest.fn() }));
jest.mock("@/actions/invoices/duplicate-invoice", () => ({ duplicateInvoice: jest.fn() }));
jest.mock("@/actions/invoices/set-reminders-paused", () => ({ setRemindersPaused: jest.fn() }));
jest.mock("@/actions/invoices/regenerate-pdf", () => ({ regenerateInvoicePdf: jest.fn() }));

import React, { type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toast } from "sonner";
import { requireAuthenticated } from "@/lib/authz";
import { cancelInvoice } from "@/actions/invoices/cancel-invoice";
import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { InvoiceActions } from "@/app/[locale]/(routes)/invoices/[invoiceId]/components/invoice-actions";
import { SendEmailDialog } from "@/app/[locale]/(routes)/invoices/[invoiceId]/components/send-email-dialog";
import InvoiceDetailPage from "@/app/[locale]/(routes)/invoices/[invoiceId]/page";
import { setRemindersPaused } from "@/actions/invoices/set-reminders-paused";
import { areRemindersOn, getInvoiceById } from "@/app/[locale]/(routes)/invoices/data/get-invoices";
import { getScheduleFrequency } from "@/app/[locale]/(routes)/invoices/data/get-schedules";
import { getInvoicePanels } from "@/lib/plugins/slots";
import { Button } from "@/components/ui/button";

(global as { React?: typeof React }).React = React;

const pageOf = async (data: object) => {
  jest.mocked(getInvoiceById).mockResolvedValue({
    id: "i1", number: "2026-1", type: "INVOICE", status: "ISSUED", currency: "EUR", pdfLanguage: null,
    billingSnapshot: { name: "Customer", street: "Long Street 5", city: "Sampletown", zip: "674 01" },
    account: { name: "Customer" }, lineItems: [], payments: [], activity: [], creditNotes: [],
    issueDate: null, dueDate: null, taxableSupplyDate: null,
    subtotal: 0, discountTotal: 0, vatTotal: 0, grandTotal: 0, paidTotal: 0, balanceDue: 0,
    reminderCount: 0, lastReminderAt: null, remindersPaused: false,
    ...data,
  } as never);
  return renderToStaticMarkup(await InvoiceDetailPage({ params: Promise.resolve({ invoiceId: "i1" }) }));
};

it("shows the postal code saved at issue", async () => {
  expect(await pageOf({})).toContain("Long Street 5, Sampletown 674 01");
});

it.each([["admin", true], ["manager", false], ["user", false]] as const)("lets a %s delete payments: %s", async (role, canDelete) => {
  jest.mocked(requireAuthenticated).mockResolvedValueOnce({ id: "u1", role });
  expect(await pageOf({})).toContain(`delete:${canDelete}`);
});

it("names the plugin that recorded a payment in the history, by its id once it is gone", async () => {
  const entry = (pluginId: string) => ({ id: pluginId, action: "PAYMENT_ADDED", actor: null, meta: { pluginId } });
  const activity = [entry("gateway"), entry("gone"), { id: "a", actor: { name: "Jana" }, meta: null }, { id: "b", actor: null, meta: null }];
  expect(await pageOf({ activity })).toContain("by:Card payments,gone,Jana,<");
});

it("shows the panels of plugins, with buttons that belong to this invoice", async () => {
  jest.mocked(getInvoicePanels).mockResolvedValueOnce([{
    plugin: { definition: { id: "gateway" } },
    panel: { id: "pay", component: ({ invoiceId, actionButton }) => <>{`Panel of ${invoiceId}`}{actionButton({ action: "link", input: { a: "1" }, label: "Create" })}</> },
  }] as Awaited<ReturnType<typeof getInvoicePanels>>);
  const html = (await pageOf({ createdBy: "u2" })).replaceAll("&quot;", '"');
  expect(getInvoicePanels).toHaveBeenLastCalledWith(expect.objectContaining({ type: "INVOICE", status: "ISSUED", createdBy: "u2" }), expect.objectContaining({ id: "u1", role: "admin" }));
  expect(html).toContain("Panel of i1");
  expect(html).toContain('{"pluginId":"gateway","invoiceId":"i1","action":"link","input":{"a":"1"},"label":"Create"}');
});

it("shows what credit notes take off, and the balance without it; as stored when one is in another currency", async () => {
  const note = (grandTotal: string, currency = "EUR") => ({ number: "C1", currency, grandTotal });
  const paid = { status: "PAID", grandTotal: "1210.00", paidTotal: "999.45", balanceDue: "210.55" };
  const summary = async (data: object) =>
    Array.from((await pageOf({ ...paid, ...data })).matchAll(/<span[^>]*>(credited|balanceDue)<\/span><span[^>]*>([^<]*)<\/span>/g), ([, label, amount]) => [label, amount]);

  expect(await summary({ creditNotes: [note("200.00"), note("10.55")] })).toEqual([["credited", "€210.55 EUR"], ["balanceDue", "€0 EUR"]]);
  expect(await summary({ status: "PARTIALLY_PAID", creditNotes: [note("100.00")] })).toEqual([["credited", "€100 EUR"], ["balanceDue", "€110.55 EUR"]]);
  expect(await summary({ creditNotes: [note("210.55", "CZK")] })).toEqual([["balanceDue", "€210.55 EUR"]]);
  expect(await summary({ creditNotes: [] })).toEqual([["balanceDue", "€210.55 EUR"]]);
});

it("names the invoice of a credit note, as a link only if the user may see that one", async () => {
  const originalInvoice = { id: "o1", type: "INVOICE", number: "2026-0", status: "PAID", createdBy: "u2" };
  const link = '<a class="text-primary hover:underline" href="/invoices/o1">2026-0</a>';
  expect(await pageOf({ type: "CREDIT_NOTE", originalInvoice })).toContain(link);

  jest.mocked(requireAuthenticated).mockResolvedValueOnce({ id: "u1", role: "user" });
  const withoutLink = await pageOf({ type: "CREDIT_NOTE", originalInvoice });
  expect(withoutLink).toContain("<span>2026-0</span>");
  expect(withoutLink).not.toContain("/invoices/o1");

  // What older versions stored on duplicates
  expect(await pageOf({ type: "INVOICE", originalInvoice })).not.toContain("originalInvoice");
  expect(await pageOf({ type: "CREDIT_NOTE", originalInvoice: { ...originalInvoice, type: "CREDIT_NOTE" } })).not.toContain("originalInvoice");
});

it("links an invoice made by a recurring invoice to it, only if the user may see that one", async () => {
  const made = { scheduleId: "s1", scheduledFor: new Date("2027-01-31T00:00:00Z") };
  jest.mocked(getScheduleFrequency).mockResolvedValueOnce("MONTHLY");
  const html = await pageOf(made);
  expect(getScheduleFrequency).toHaveBeenLastCalledWith("s1");
  expect(html).toContain('href="/invoices/recurring/s1"');
  expect(html).toContain("recurring.frequencies.MONTHLY");
  expect(html).toContain("2027-01-31");

  const withoutLink = await pageOf(made);
  expect(withoutLink).toContain("2027-01-31");
  expect(withoutLink).not.toContain("/invoices/recurring");
  expect(await pageOf({})).not.toContain("recurring.");
});

it.each<[string, boolean, object, string[]]>([
  ["nothing while they are off", false, {}, []],
  ["nothing on a credit note", true, { type: "CREDIT_NOTE" }, []],
  ["that none was sent yet", true, {}, ["title", "none", "pause"]],
  ["how many were sent, also once they are off", false, { reminderCount: 2, lastReminderAt: new Date("2024-03-04") }, ["title", "sent", "pause"]],
  ["that they are paused", false, { remindersPaused: true }, ["title", "none", "paused", "resume"]],
  ["no button on a paid invoice", true, { status: "PAID" }, ["title", "none"]],
])("payment reminders: shows %s", async (_, on, data, keys) => {
  jest.mocked(areRemindersOn).mockResolvedValue(on);
  const html = await pageOf(data);
  expect(Array.from(html.matchAll(/reminders\.(\w+)/g), (m) => m[1]).sort()).toEqual([...keys].sort());
});

it.each([false, true])("switches the reminders of the invoice (paused: %s)", async (remindersPaused) => {
  const actions = InvoiceActions({ invoiceId: "i1", status: "OVERDUE", balanceDue: "1", currency: "EUR", remindersPaused });
  buttons(actions).find((b) => renderToStaticMarkup(b).includes("reminders."))!.props.onClick();
  expect(setRemindersPaused).toHaveBeenLastCalledWith("i1", !remindersPaused);
});

// Invoice dates are calendar days kept as UTC times; the list, the PDF and the overdue job read the UTC day.
it("shows the issue and due dates as the stored UTC day, like the list and the PDF", async () => {
  jest.mocked(getInvoiceById).mockResolvedValue({
    id: "i1", number: "2026-1", type: "INVOICE", status: "ISSUED", currency: "EUR", pdfLanguage: null,
    billingSnapshot: { name: "Customer" }, account: { name: "Customer" }, lineItems: [], payments: [], activity: [], creditNotes: [],
    issueDate: new Date("2026-03-01T23:30:00.000Z"), dueDate: new Date("2026-03-15T23:30:00.000Z"), taxableSupplyDate: null,
    subtotal: 0, discountTotal: 0, vatTotal: 0, grandTotal: 0, paidTotal: 0, balanceDue: 0,
  } as never);
  const html = renderToStaticMarkup(await InvoiceDetailPage({ params: Promise.resolve({ invoiceId: "i1" }) }));
  expect(html).toContain("<span>2026-03-01</span>");
  expect(html).toContain("<span>2026-03-15</span>");
});

type Props = { variant?: string; onClick: () => unknown; children?: ReactNode };
function buttons(node: ReactNode): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as ReactElement<Props>;
  return el.type === Button ? [el] : buttons(el.props.children);
}

it.each([
  ["issue", "default", issueInvoice],
  ["cancel", "destructive", cancelInvoice],
])("says so and reloads when the invoice to %s is no longer a draft", async (_, variant, action) => {
  jest.clearAllMocks();
  jest.mocked(action as jest.Mock).mockResolvedValueOnce({ error: "NOT_DRAFT" });
  (globalThis as { confirm?: unknown }).confirm = () => true;
  const actions = InvoiceActions({ invoiceId: "i1", status: "DRAFT", balanceDue: "0", currency: "EUR" });
  buttons(actions).find((b) => b.props.variant === variant)!.props.onClick();
  await new Promise((resolve) => setTimeout(resolve));

  expect(toast.error).toHaveBeenCalledWith("notDraft");
  expect(toast.success).not.toHaveBeenCalled();
  expect(refresh).toHaveBeenCalled();
});

it("says that the invoice to issue has no number series", async () => {
  jest.clearAllMocks();
  jest.mocked(issueInvoice as jest.Mock).mockResolvedValueOnce({ error: "NO_SERIES" });
  const actions = InvoiceActions({ invoiceId: "i1", status: "DRAFT", balanceDue: "0", currency: "EUR" });
  buttons(actions).find((b) => b.props.variant === "default")!.props.onClick();
  await new Promise((resolve) => setTimeout(resolve));

  expect(toast.error).toHaveBeenCalledWith("noSeries", { duration: 15000 });
  expect(toast.success).not.toHaveBeenCalled();
});

it.each([["ISSUED", true], ["SENT", true], ["OVERDUE", true], ["PAID", false]])("offers Send by Email on %s: %s", (status, offered) => {
  const actions = InvoiceActions({ invoiceId: "i1", status, balanceDue: "0", currency: "EUR" });
  const types = [actions.props.children].flat(2).map((child: ReactElement | false) => child && child.type);
  expect(types.includes(SendEmailDialog)).toBe(offered);
});
