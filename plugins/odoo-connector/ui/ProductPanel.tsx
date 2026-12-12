import type { ProductSlotProps } from "@nextcrm/plugin-sdk";
import { localTime, type Settings, type Secrets } from "../settings";
import { productPanelData } from "./data";
import { isolate } from "./isolate";

export async function ProductPanel({ productId, ctx }: ProductSlotProps<Settings, Secrets>) {
  const d = await productPanelData(ctx, productId);
  if (!d) return null;
  return (
    <div className="space-y-1 rounded-md border p-3 text-sm">
      <div className="font-medium">Odoo</div>
      <a className="underline" href={d.url} target="_blank" rel="noreferrer">{ctx.t("product.linked", { id: d.odooId })}</a>
      {d.syncedAt && <div className="text-muted-foreground">{isolate(ctx.t("panel.synced", { date: localTime(ctx, d.syncedAt) }), localTime(ctx, d.syncedAt))}</div>}
    </div>
  );
}
