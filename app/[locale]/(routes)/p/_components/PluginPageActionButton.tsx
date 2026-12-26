"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { runPluginInvoiceActionAction, runPluginPageActionAction } from "../_actions/page-actions";

/** With `invoiceId` it runs an invoice action, else a page action. */
export function PluginPageActionButton({ pluginId, invoiceId, action, input, label }: { pluginId: string; invoiceId?: string; action: string; input: Record<string, string>; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = () => start(async () => {
    const res = invoiceId ? await runPluginInvoiceActionAction(pluginId, action, invoiceId, input) : await runPluginPageActionAction(pluginId, action, input);
    if (!res.ok) { toast.error(res.error ?? "Error"); return; }
    if (res.message) toast.success(res.message);
    router.refresh();
  });
  return <Button size="sm" variant="outline" disabled={pending} onClick={run}>{label}</Button>;
}
