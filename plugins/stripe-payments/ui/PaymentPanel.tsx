import type { InvoiceSlotProps } from "@nextcrm/plugin-sdk";
import { toMinor } from "../amounts";
import { isCurrent, isWatched, storedLinks } from "../links";
import { mode, type Secrets, type Settings } from "../settings";
import { CopyButton } from "./CopyButton";

export async function PaymentPanel({ invoiceId, ctx, actionButton }: InvoiceSlotProps<Settings, Secrets>) {
  if (!ctx.settings.enabled) return null;
  const invoice = await ctx.data.invoices.get(invoiceId);
  if (!invoice?.amountOwed) return null;
  const amount = `${invoice.amountOwed} ${invoice.currency}`;
  const active = (await storedLinks(ctx, invoiceId)).filter((l) => l.active && isWatched(ctx, l));
  const link = active.find((l) => isCurrent(l, invoice));
  const create = actionButton({ action: "create-link", input: {}, label: ctx.t("panel.create") });
  return (
    <div className="space-y-2 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2 font-medium">
        {ctx.t("panel.title")}
        {ctx.secrets.apiKey && mode(ctx) === "test" && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">{ctx.t("panel.testMode")}</span>}
      </div>
      {!ctx.secrets.apiKey ? <p className="text-muted-foreground">{ctx.t("panel.noKey")}</p>
        : link ? (
          <>
            <p>{ctx.t("panel.amount")} <bdi>{amount}</bdi></p>
            <div className="flex gap-2">
              <input readOnly dir="ltr" value={link.url} aria-label={ctx.t("panel.title")} className="h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 font-mono text-xs" />
              <CopyButton text={link.url} label={ctx.t("panel.copy")} copiedLabel={ctx.t("panel.copied")} />
            </div>
            <p className="text-xs text-muted-foreground">{ctx.t("panel.hint")}</p>
          </>
        )
        : toMinor(invoice.amountOwed, invoice.currency) === null ? <p className="text-muted-foreground">{ctx.t("error.amount", { amount })}</p>
        : (
          <>
            <p className="text-muted-foreground">{ctx.t(active.length ? "panel.changed" : "panel.none")} <bdi>{amount}</bdi></p>
            {create}
          </>
        )}
    </div>
  );
}
