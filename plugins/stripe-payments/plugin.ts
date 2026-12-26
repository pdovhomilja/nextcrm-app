import { definePlugin } from "@nextcrm/plugin-sdk";
import { check } from "./check";
import { createLink, switchAllOff } from "./links";
import { secretsSchema, settingsSchema } from "./settings";
import { PaymentPanel } from "./ui/PaymentPanel";

export default definePlugin({
  id: "stripe-payments",
  name: "Stripe payments",
  version: "0.1.0",
  sdk: "^0.2.8",
  description: "Creates a Stripe payment link for an issued invoice and records the card payment on the invoice.",
  permissions: ["http", "invoices:read", "payments:create", "notify"],
  settings: settingsSchema,
  secrets: secretsSchema,
  extensions: (x) => {
    x.cron("check", "*/15 * * * *", check);
    x.invoicePanel({ id: "payment", component: PaymentPanel });
    x.invoiceAction({ id: "create-link", handler: (ctx, invoiceId) => createLink(ctx, invoiceId) });
  },
  onUninstall: switchAllOff,
});
