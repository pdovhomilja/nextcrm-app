"use client";

import {
  Bar,
  BarChart,
  Area,
  AreaChart,
  Pie,
  PieChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Cell,
  LabelList,
} from "recharts";
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
} from "@/components/ui/chart";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { ChartDataPoint } from "@/actions/reports/types";
import { useLocale, useTranslations } from "next-intl";

// The data keys of the series; their labels are in ReportsPage.charts.series.
export const CHART_SERIES = ["Number", "Created", "Completed"] as const;
type ChartSeries = (typeof CHART_SERIES)[number];

type ReportChartProps = {
  data: ChartDataPoint[];
  titleKey: string;
  type?: "bar" | "area" | "pie";
  categories?: ChartSeries[];
  layout?: "vertical" | "horizontal";
};

const CHART_COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
];

function buildChartConfig(categories: ChartSeries[], label: (series: ChartSeries) => string): ChartConfig {
  const config: ChartConfig = {};
  categories.forEach((cat, i) => {
    config[cat] = {
      label: label(cat),
      color: CHART_COLORS[i % CHART_COLORS.length],
    };
  });
  return config;
}

export function ReportChart({
  data,
  titleKey,
  type = "bar",
  categories = ["Number"],
  layout = "vertical",
}: ReportChartProps) {
  const t = useTranslations("ReportsPage.charts");
  const locale = useLocale();
  const formatTick = (value: number) => value.toLocaleString(locale);
  // The pie legend names its slices from the config, so the pie gets one entry per row. No `color`: ChartStyle
  // writes coloured keys into a <style> tag, and the slices get their colour from <Cell fill> anyway.
  const chartConfig: ChartConfig =
    type === "pie"
      ? Object.fromEntries((data ?? []).map((d) => [d.name, { label: d.name }]))
      : buildChartConfig(categories, (series) => t(`series.${series}`));
  const showLegend = categories.length > 1;

  if (!data || data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t(titleKey)}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center h-48 text-muted-foreground">
            {t("noData")}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t(titleKey)}</CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig} className="h-72 w-full">
          {type === "bar" ? (
            <BarChart
              data={data}
              layout={layout === "horizontal" ? "vertical" : "horizontal"}
              margin={{ left: 12, right: 12 }}
            >
              <CartesianGrid vertical={false} />
              {/* No fragments here: Recharts 2 does not see axes inside them under React 19. */}
              {layout === "horizontal" ? (
                <YAxis dataKey="name" type="category" tickLine={false} axisLine={false} width={100} />
              ) : (
                <XAxis dataKey="name" tickLine={false} axisLine={false} tickMargin={8} />
              )}
              {layout === "horizontal" ? (
                <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={formatTick} allowDecimals={false} />
              ) : (
                <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={formatTick} allowDecimals={false} />
              )}
              <ChartTooltip content={<ChartTooltipContent />} />
              {showLegend && <ChartLegend content={<ChartLegendContent />} />}
              {categories.map((cat, i) => (
                <Bar
                  key={cat}
                  dataKey={cat}
                  fill={CHART_COLORS[i % CHART_COLORS.length]}
                  radius={[4, 4, 0, 0]}
                />
              ))}
            </BarChart>
          ) : type === "area" ? (
            <AreaChart data={data} margin={{ left: 12, right: 12 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="name" tickLine={false} axisLine={false} tickMargin={8} />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={48}
                tickFormatter={formatTick} allowDecimals={false}
              />
              <ChartTooltip content={<ChartTooltipContent />} />
              {showLegend && <ChartLegend content={<ChartLegendContent />} />}
              {categories.map((cat, i) => (
                <Area
                  key={cat}
                  dataKey={cat}
                  type="monotone"
                  fill={CHART_COLORS[i % CHART_COLORS.length]}
                  fillOpacity={0.2}
                  stroke={CHART_COLORS[i % CHART_COLORS.length]}
                  strokeWidth={2}
                />
              ))}
            </AreaChart>
          ) : (
            <PieChart>
              <ChartTooltip content={<ChartTooltipContent />} />
              <Pie
                data={data}
                dataKey="Number"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={100}
                strokeWidth={2}
              >
                {data.map((_, i) => (
                  <Cell
                    key={i}
                    fill={CHART_COLORS[i % CHART_COLORS.length]}
                  />
                ))}
                <LabelList
                  dataKey="name"
                  position="outside"
                  className="fill-foreground text-xs"
                />
              </Pie>
              <ChartLegend content={<ChartLegendContent nameKey="name" />} />
            </PieChart>
          )}
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
