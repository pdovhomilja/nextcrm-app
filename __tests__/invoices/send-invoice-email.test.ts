const send = jest.fn();
jest.mock("@/lib/resend", () => ({ __esModule: true, default: jest.fn(async () => ({ emails: { send } })) }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    invoices: { findUniqueOrThrow: jest.fn(), updateMany: jest.fn() },
    invoice_Activity: { create: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/actions/get-user", () => ({ getUser: jest.fn(async () => ({ id: "u1", role: "admin", userLanguage: "en" })) }));
jest.mock("@/lib/authz", () => ({ mapLegacyRole: (r: string) => r }));
jest.mock("@/lib/invoices/storage", () => ({ getInvoicePdfStream: jest.fn(async () => [new Uint8Array([1])]) }));
jest.mock("@/emails/InvoiceEmail", () => ({ InvoiceEmail: jest.fn(() => null) }));
jest.mock("@react-email/render", () => ({ render: jest.fn(async () => "<p></p>") }));

import { prismadb } from "@/lib/prisma";
import { sendInvoiceEmail } from "@/actions/invoices/send-invoice-email";

const input = { invoiceId: "i1", to: "client@x.example" };
const invoice = (status: string) =>
  (prismadb.invoices.findUniqueOrThrow as jest.Mock).mockResolvedValue({
    id: "i1", number: "2026-1", status, createdBy: "u1", pdfStorageKey: "k", account: { name: "Client" },
  });

const action = () => (prismadb.invoice_Activity.create as jest.Mock).mock.calls[0][0].data.action;

describe("sendInvoiceEmail", () => {
  let log: jest.SpyInstance;
  beforeEach(() => {
    jest.clearAllMocks();
    (prismadb.$transaction as jest.Mock).mockImplementation((fn) => fn(prismadb));
    log = jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => log.mockRestore());

  it("marks an issued invoice as sent when the email went out", async () => {
    invoice("ISSUED");
    (prismadb.invoices.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    send.mockResolvedValue({ data: { id: "m1" }, error: null });
    expect(await sendInvoiceEmail(input)).toEqual({ success: true });
    expect(prismadb.invoices.updateMany).toHaveBeenCalledWith({ where: { id: "i1", status: "ISSUED" }, data: { status: "SENT" } });
    expect(action()).toBe("SENT");
  });

  it("keeps the status of an invoice paid during the send, and still records that the email went out", async () => {
    invoice("ISSUED");
    (prismadb.invoices.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    send.mockResolvedValue({ data: { id: "m1" }, error: null });
    expect(await sendInvoiceEmail(input)).toEqual({ success: true });
    expect(action()).toBe("EMAIL_SENT");
  });

  it.each(["ISSUED", "PAID"])("changes nothing on a %s invoice when Resend refuses the email", async (status) => {
    invoice(status);
    send.mockResolvedValue({ data: null, error: { name: "validation_error", statusCode: 422, message: "raw text" } });
    expect(await sendInvoiceEmail(input)).toEqual({ success: false });
    expect(prismadb.invoices.updateMany).not.toHaveBeenCalled();
    expect(prismadb.invoice_Activity.create).not.toHaveBeenCalled();
    expect(log.mock.calls).toEqual([["[SEND_INVOICE_EMAIL] email not sent: validation_error"]]);
  });
});
