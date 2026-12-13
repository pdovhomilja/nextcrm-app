import { Archive } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ArchivedRecord } from "@/lib/crm/archived-record";
import { RestoreButton } from "./RestoreButton";

interface ArchivedRecordViewProps {
  /** From findArchivedRecord, which returns one only to a user the record's restore allows. */
  archived: Pick<ArchivedRecord<unknown>, "archivedAt" | "archivedBy">;
  recordId: string;
  name: string;
  /** Read-only fields to show; empty values are left out. */
  fields: { label: string; value: string | null | undefined }[];
  /** The record type's existing restore server action. */
  restore: (id: string) => Promise<{ error?: string }>;
}

// An archived record's page, for every record type: a banner with who archived it and when, the record
// read-only, and Restore. Render it only with a record from findArchivedRecord.
export async function ArchivedRecordView({ archived, recordId, name, fields, restore }: ArchivedRecordViewProps) {
  const t = await getTranslations("ArchivedRecord");
  const format = await getFormatter();
  const date = format.dateTime(archived.archivedAt, { dateStyle: "medium", timeStyle: "short" });
  const shown = fields.filter((f) => f.value);

  return (
    <div className="space-y-5">
      <Alert>
        <Archive className="h-4 w-4" />
        <AlertTitle>{t("title")}</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>
            {archived.archivedBy ? t("archivedOnBy", { date, user: archived.archivedBy }) : t("archivedOn", { date })}{" "}
            {t("readOnly")}
          </span>
          <RestoreButton
            recordId={recordId}
            restore={restore}
            labels={{ restore: t("restore"), restoring: t("restoring"), restored: t("restored") }}
          />
        </AlertDescription>
      </Alert>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle>{name}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {shown.map((f) => (
              <div key={f.label}>
                <dt className="text-sm text-muted-foreground">{f.label}</dt>
                <dd className="text-sm">{f.value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
