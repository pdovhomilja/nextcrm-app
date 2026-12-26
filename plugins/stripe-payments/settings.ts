import { createHmac } from "node:crypto";
import { z, type PluginContext } from "@nextcrm/plugin-sdk";

export const settingsSchema = z.object({ enabled: z.boolean().default(false) });
/** Only a restricted key: a full one (sk_) could refund and pay out. */
export const secretsSchema = z.object({
  apiKey: z.string().regex(/^rk_(test|live)_[A-Za-z0-9]{10,}$/, "A restricted Stripe key, starting with rk_live_ or rk_test_").optional(),
});

export type Settings = z.infer<typeof settingsSchema>;
export type Secrets = z.infer<typeof secretsSchema>;
export type Ctx = PluginContext<Settings, Secrets>;

/** Test and live mode do not see each other's links. */
export const mode = (ctx: Ctx) => (ctx.secrets.apiKey?.startsWith("rk_live_") ? "live" : "test");
/** Tells one key from another without storing it. */
export const keyId = (ctx: Ctx) => createHmac("sha256", ctx.secrets.apiKey ?? "").update("stripe-payments").digest("hex").slice(0, 16);
