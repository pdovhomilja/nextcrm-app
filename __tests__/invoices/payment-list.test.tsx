const refresh = jest.fn();
// No jsdom here: the button is called as a function, and a transition runs at once.
jest.mock("react", () => ({ ...jest.requireActual("react"), useTransition: () => [false, (run: () => unknown) => run()] }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
jest.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string, values?: object) => `${namespace}.${key}${values ? JSON.stringify(values) : ""}`,
}));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/app/[locale]/(routes)/invoices/[invoiceId]/components/add-payment-dialog", () => ({ PAYMENT_METHODS: {} }));
jest.mock("@/actions/invoices/delete-payment", () => ({ deletePayment: jest.fn() }));

import React, { type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toast } from "sonner";
import { deletePayment } from "@/actions/invoices/delete-payment";
import { DeletePaymentButton } from "@/app/[locale]/(routes)/invoices/[invoiceId]/components/delete-payment-button";
import { PaymentList } from "@/app/[locale]/(routes)/invoices/[invoiceId]/components/payment-list";
import { AlertDialogAction, AlertDialogDescription } from "@/components/ui/alert-dialog";

(global as { React?: typeof React }).React = React;

type Props = { children?: ReactNode; paymentId?: string; onClick?: () => unknown };
function all(node: ReactNode, type: unknown): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap((n) => all(n, type));
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as ReactElement<Props>;
  return [...(el.type === type ? [el] : []), ...all(el.props.children, type)];
}

const payment = { id: "p1", paidAt: "2026-12-14T00:00:00.000Z", amount: "1210.5", method: null, reference: null, note: null };
const list = (canDelete: boolean) =>
  PaymentList({ payments: [payment, { ...payment, id: "p2" }], currency: "EUR", locale: "en", canDelete });

it("offers to delete each payment only to those who can", () => {
  expect(all(list(true), DeletePaymentButton).map((b) => b.props.paymentId)).toEqual(["p1", "p2"]);
  expect(all(list(false), DeletePaymentButton)).toEqual([]);
});

const dialog = () => DeletePaymentButton(all(list(true), DeletePaymentButton)[0].props as Parameters<typeof DeletePaymentButton>[0]);
const confirm = async () => {
  jest.clearAllMocks();
  await all(dialog(), AlertDialogAction)[0].props.onClick!();
  await new Promise((resolve) => setTimeout(resolve));
};

it("names the amount and the date before it deletes", () => {
  const text = renderToStaticMarkup(<>{all(dialog(), AlertDialogDescription)[0].props.children}</>);
  expect(text).toContain("<bdi>€1,210.50 EUR</bdi>");
  expect(text).toContain("<bdi>2026-12-14</bdi>");
});

it("deletes the payment and reloads the page", async () => {
  jest.mocked(deletePayment).mockResolvedValue({ id: "i1" } as never);
  await confirm();
  expect(deletePayment).toHaveBeenCalledWith("p1");
  expect(toast.success).toHaveBeenCalled();
  expect(refresh).toHaveBeenCalled();
});

it.each([
  ["PAYMENT_GONE", "InvoicesPage.payment.gone"],
  ["FORBIDDEN", "InvoicesPage.payment.deleteForbidden"],
])("says why nothing was deleted (%s), and reloads the page", async (error, message) => {
  jest.mocked(deletePayment).mockResolvedValue({ error } as never);
  await confirm();
  expect(toast.error).toHaveBeenCalledWith(message);
  expect(toast.success).not.toHaveBeenCalled();
  expect(refresh).toHaveBeenCalled();
});

it("says so when the deletion fails", async () => {
  jest.mocked(deletePayment).mockRejectedValue(new Error("offline"));
  await confirm();
  expect(toast.error).toHaveBeenCalledWith("InvoiceDetail.actionFailed");
});

it("shows the number a plugin payment has at the gateway", () => {
  const html = renderToStaticMarkup(PaymentList({ payments: [{ ...payment, externalId: "pay_123" }], currency: "EUR", locale: "en", canDelete: false }));
  expect(html).toContain(">pay_123</td>");
});
