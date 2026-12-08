"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

interface RestoreButtonProps {
  recordId: string;
  /** The record type's existing restore server action; it checks permission and writes the audit row. */
  restore: (id: string) => Promise<{ error?: string }>;
  labels: { restore: string; restoring: string; restored: string };
}

export function RestoreButton({ recordId, restore, labels }: RestoreButtonProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const onClick = () =>
    startTransition(async () => {
      const result = await restore(recordId);
      if (result?.error) {
        toast.error(result.error);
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
