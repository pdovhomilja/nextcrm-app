import { useLocale, useTranslations } from "next-intl";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ForecastRow } from "@/actions/reports/sales";
import { withMonthNames } from "@/lib/reports/shown-names";

type ForecastTableProps = { rows: ForecastRow[]; money: (value: number) => string };

export function ForecastTable({ rows, money }: ForecastTableProps) {
  const t = useTranslations("ReportsPage");
  const locale = useLocale();
  const showNotWeighted = rows.some((row) => row.notWeighted !== 0);
  const label = (row: ForecastRow) =>
    row.name === "overdue" || row.name === "noCloseDate" || row.name === "total"
      ? t(`sales.forecast.${row.name}`)
      : withMonthNames([row], locale)[0].name;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("sales.forecast.title")}</CardTitle>
        <CardDescription>
          {t("sales.forecast.description")}
          {showNotWeighted && ` ${t("sales.forecast.notWeightedHint")}`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground">{t("charts.noData")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th scope="col" className="py-2 text-start font-medium">{t("sales.forecast.expectedClose")}</th>
                  <th scope="col" className="py-2 ps-4 text-end font-medium">{t("sales.forecast.deals")}</th>
                  <th scope="col" className="py-2 ps-4 text-end font-medium">{t("sales.forecast.budget")}</th>
                  <th scope="col" className="py-2 ps-4 text-end font-medium">{t("sales.forecast.weighted")}</th>
                  {showNotWeighted && (
                    <th scope="col" className="py-2 ps-4 text-end font-medium">{t("sales.forecast.notWeighted")}</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.name} className={row.name === "total" ? "font-semibold" : "border-b"}>
                    <th scope="row" className={`py-2 text-start ${row.name === "total" ? "" : "font-normal"}`}>{label(row)}</th>
                    <td className="py-2 ps-4 text-end">{row.deals.toLocaleString(locale)}</td>
                    <td className="py-2 ps-4 text-end">{money(row.budget)}</td>
                    <td className="py-2 ps-4 text-end">{row.weighted === null ? "–" : money(row.weighted)}</td>
                    {showNotWeighted && <td className="py-2 ps-4 text-end">{money(row.notWeighted)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
