import { NextRequest } from "next/server";
import { eInvoiceResponse } from "@/lib/invoices/einvoice-response";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ invoiceId: string }> }) {
  return eInvoiceResponse((await params).invoiceId, "isdoc", { partner: true });
}
