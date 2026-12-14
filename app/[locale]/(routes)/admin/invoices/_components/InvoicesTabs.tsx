"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

const tabs = [
  { labelKey: "settings", href: "/admin/invoices/settings" },
  { labelKey: "series", href: "/admin/invoices/series" },
  { labelKey: "taxRates", href: "/admin/invoices/tax-rates" },
] as const;

export function InvoicesTabs() {
  const t = useTranslations("InvoicesAdminPage.tabs");
  const pathname = usePathname();

  return (
    <div className="border-b">
      <nav className="flex gap-1 -mb-px" aria-label={t("label")}>
        {tabs.map(({ labelKey, href }) => {
          const isActive = pathname.endsWith(href) || pathname.includes(href + "/");
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "px-4 py-2 text-sm font-medium border-b-2 transition-colors",
                isActive
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted"
              )}
            >
              {t(labelKey)}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
