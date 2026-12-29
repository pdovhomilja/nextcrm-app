import type { InvoiceSlotProps } from "@nextcrm/plugin-sdk";
import { formatXno, paymentUri } from "../nano";
import { isCurrent, storedQuotes, utc } from "../quotes";
import { payTo, type Secrets, type Settings } from "../settings";
import { CopyButton } from "./CopyButton";

export async function PaymentPanel({ invoiceId, ctx, actionButton }: InvoiceSlotProps<Settings, Secrets>) {
  if (!ctx.settings.enabled) return null;
  const invoice = await ctx.data.invoices.get(invoiceId);
  if (!invoice?.amountOwed) return null;
  const owed = `${invoice.amountOwed} ${invoice.currency}`;
  const account = payTo(ctx);
  const quotes = await storedQuotes(ctx, invoiceId);
  const quote = quotes.find((q) => isCurrent(ctx, q, invoice));
  const create = actionButton({ action: "create-quote", input: {}, label: ctx.t("panel.create") });
  const field = "h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 font-mono text-xs";
  return (
    <div className="space-y-2 rounded-md border p-3 text-sm">
      <div className="font-medium">{ctx.t("panel.title")}</div>
      {!account || !ctx.secrets.nodeUrl ? <p className="text-muted-foreground">{ctx.t("panel.notSet")}</p>
        : quote ? (
          <>
            <p>{ctx.t("panel.amount")} <bdi>{formatXno(BigInt(quote.raw))} XNO</bdi> <span className="text-muted-foreground">({ctx.t("panel.for", { owed, price: `${quote.price} ${quote.currency}` })})</span></p>
            <div className="flex gap-2">
              <input readOnly dir="ltr" value={quote.account} aria-label={ctx.t("panel.account")} className={field} />
              <CopyButton text={quote.account} label={ctx.t("panel.copyAccount")} copiedLabel={ctx.t("panel.copied")} />
            </div>
            <div className="flex gap-2">
              <input readOnly dir="ltr" value={paymentUri(quote.account, BigInt(quote.raw))} aria-label={ctx.t("panel.uri")} className={field} />
              <CopyButton text={paymentUri(quote.account, BigInt(quote.raw))} label={ctx.t("panel.copyUri")} copiedLabel={ctx.t("panel.copied")} />
            </div>
            <p className="text-xs text-muted-foreground">{ctx.t("panel.hint", { until: utc(quote.expiresAt) })}</p>
          </>
        ) : (
          <>
            <p className="text-muted-foreground">{ctx.t(quotes.some((q) => !q.paidBy) ? "panel.changed" : "panel.none")} <bdi>{owed}</bdi></p>
            {create}
          </>
        )}
    </div>
  );
}
