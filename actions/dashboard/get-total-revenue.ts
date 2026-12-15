import { prismadb } from "@/lib/prisma";
import { getExchangeRates, convertAmount } from "@/lib/currency";
import { Decimal } from "@prisma/client/runtime/client";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import { invoiceReadScopeWhere } from "@/lib/invoices/permissions";

// Money received on the invoices the caller can read: paid amounts of
// invoices minus paid amounts of credit notes (proformas, drafts, cancelled
// and other statuses left out), converted like getExpectedRevenue.
export const getTotalRevenue = async (displayCurrency: string) => {
  let user;
  try {
    user = await requireAuthenticated({ partner: true });
  } catch (e) {
    if (e instanceof AuthenticationError) return 0;
    throw e;
  }
  const sums = await prismadb.invoices.groupBy({
    by: ["type", "currency"],
    where: {
      AND: [
        {
          type: { in: ["INVOICE", "CREDIT_NOTE"] },
          status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE", "PAID"] },
        },
        invoiceReadScopeWhere(user),
      ],
    },
    _sum: { paidTotal: true },
  });

  const rates = await getExchangeRates();

  let total = new Decimal(0);
  for (const row of sums) {
    const paid = new Decimal(row._sum.paidTotal?.toString() ?? "0");
    const converted = convertAmount(paid, row.currency, displayCurrency, rates) ?? paid;
    total = row.type === "CREDIT_NOTE" ? total.sub(converted) : total.add(converted);
  }

  return total.toNumber();
};
