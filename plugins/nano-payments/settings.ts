import { z, type PluginContext } from "@nextcrm/plugin-sdk";
import { canonicalAccount } from "./nano";

export const settingsSchema = z.object({
  enabled: z.boolean().default(false),
  /** Where customers send the money. The plugin holds no key and can never move it. */
  account: z.string().trim().refine((a) => a === "" || canonicalAccount(a) !== null, "A Nano account, nano_ followed by 60 letters and digits, with a correct checksum").default(""),
  /** How long a customer may pay the amount quoted at the present price. */
  quoteMinutes: z.number().int().min(10).max(1440).default(60),
});
/** The node may be one of a provider that puts a key into the URL. */
export const secretsSchema = z.object({
  nodeUrl: z.string().trim().regex(/^https:\/\/[^\s/]+\S*$/, "The https URL of a Nano node's RPC, e.g. https://node.example.com/rpc").optional(),
});

export type Settings = z.infer<typeof settingsSchema>;
export type Secrets = z.infer<typeof secretsSchema>;
export type Ctx = PluginContext<Settings, Secrets>;

/** The account to be paid, or null while none is set. */
export const payTo = (ctx: Ctx) => canonicalAccount(ctx.settings.account);
