import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { ScheduleProblem } from "@/lib/invoices/schedules";

interface ScheduleStatusProps {
  schedule: { paused: boolean; nextRunDate: Date | null; lastProblem: ScheduleProblem | null };
}

export function ScheduleStatus({ schedule }: ScheduleStatusProps) {
  const t = useTranslations("InvoicesPage.recurring");
  const status = schedule.nextRunDate === null ? "ended" : schedule.paused ? "paused" : "active";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant={status === "active" ? "default" : "secondary"}>{t(`status.${status}`)}</Badge>
      {schedule.lastProblem && (
        <span className="text-sm text-destructive">{t(`problems.${schedule.lastProblem}`)}</span>
      )}
    </div>
  );
}
