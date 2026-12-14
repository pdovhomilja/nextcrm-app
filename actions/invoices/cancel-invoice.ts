"use server";

import { prismadb } from "@/lib/prisma";
import { getUser } from "@/actions/get-user";
import { canCancelInvoice } from "@/lib/invoices/permissions";
import { notDraft } from "@/lib/invoices/not-draft";
import { mapLegacyRole } from "@/lib/authz";
import { serializeDecimals } from "@/lib/serialize-decimals";

export async function cancelInvoice(invoiceId: string) {
  const user = await getUser();

  const invoice = await prismadb.invoices.findUniqueOrThrow({
    where: { id: invoiceId },
    select: { status: true, createdBy: true },
  });

  if (
    !canCancelInvoice(
      { status: "DRAFT", createdBy: invoice.createdBy },
      { id: user.id, role: mapLegacyRole(user.role) }
    )
  ) {
    throw new Error("Cannot cancel this invoice");
  }
  if (invoice.status !== "DRAFT") return { error: "NOT_DRAFT" as const };

  const updated = await prismadb.invoices.update({
    where: { id: invoiceId, status: "DRAFT" },
    data: {
      status: "CANCELLED",
      activity: {
        create: { actorId: user.id, action: "CANCELLED" },
      },
    },
  }).catch(notDraft);

  return "error" in updated ? updated : serializeDecimals(updated);
}
