"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { runPluginAdminActionAction } from "../_actions/plugins";

export function PluginAdminActions({ pluginId, actions }: { pluginId: string; actions: { id: string; label: string }[] }) {
  const tc = useTranslations("Common");
  const tErr = useTranslations("DataTable");
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (id: string) => start(async () => {
    const res = await runPluginAdminActionAction(pluginId, id);
    if (!res.ok) { toast.error(res.error ? listErrorText(tErr, res.error) : tc("error")); return; }
    if (res.message) toast.success(res.message);
    router.refresh();
  });
  return <>{actions.map((a) => <Button key={a.id} variant="outline" disabled={pending} onClick={() => run(a.id)}>{a.label}</Button>)}</>;
}
