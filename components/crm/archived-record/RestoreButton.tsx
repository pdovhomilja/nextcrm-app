"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { listErrorText } from "@/lib/list-action-error";

interface RestoreButtonProps {
  recordId: string;
  /** The record type's existing restore server action; it checks permission and writes the audit row. */
  restore: (id: string) => Promise<{ error?: string }>;
  labels: { restore: string; restoring: string; restored: string };
}

export function RestoreButton({ recordId, restore, labels }: RestoreButtonProps) {
  const router = useRouter();
  const tTable = useTranslations("DataTable");
  const [pending, startTransition] = useTransition();

  const onClick = () =>
    startTransition(async () => {
      const result = await restore(recordId);
      if (result?.error) {
        toast.error(listErrorText(tTable, result.error));
        return;
      }
      toast.success(labels.restored);
      // The page re-renders with the live record.
      router.refresh();
    });

  return (
    <Button onClick={onClick} disabled={pending} size="sm">
      {pending ? labels.restoring : labels.restore}
    </Button>
  );
}
