import { definePlugin } from "@nextcrm/plugin-sdk";
import { check } from "./check";
import { createQuote } from "./quotes";
import { secretsSchema, settingsSchema } from "./settings";
import { PaymentPanel } from "./ui/PaymentPanel";

export default definePlugin({
  id: "nano-payments",
  name: "Nano payments",
  version: "0.1.0",
  sdk: "^0.2.8",
  description: "Quotes an issued invoice in Nano (XNO), paid straight to your own account, and records the payment on the invoice.",
  permissions: ["http", "invoices:read", "payments:create", "notify"],
  settings: settingsSchema,
  secrets: secretsSchema,
  extensions: (x) => {
    x.cron("check", "*/5 * * * *", check);
    x.invoicePanel({ id: "payment", component: PaymentPanel });
    x.invoiceAction({ id: "create-quote", handler: (ctx, invoiceId) => createQuote(ctx, invoiceId) });
  },
});
