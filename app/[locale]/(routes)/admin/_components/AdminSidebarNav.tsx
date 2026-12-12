"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { Key, Users, Settings, SlidersHorizontal, ClipboardList, Coins, FileText, CalendarClock, Puzzle, Tags, ShoppingCart } from "lucide-react";

const navItems = [
  { labelKey: "AppShell.adminMenu.llmKeys", href: "/admin/llm-keys", icon: Key },
  { labelKey: "AdminPage.usersAdmin", href: "/admin/users", icon: Users },
  { labelKey: "AppShell.adminMenu.services", href: "/admin/services", icon: Settings },
  { labelKey: "AppShell.adminMenu.crmSettings", href: "/admin/crm-settings", icon: SlidersHorizontal },
  { labelKey: "AppShell.adminMenu.funnelSettings", href: "/admin/funnel-settings", icon: SlidersHorizontal },
  { labelKey: "AppShell.adminMenu.calendarSettings", href: "/admin/calendar-settings", icon: CalendarClock },
  { labelKey: "AppShell.adminMenu.auditLog", href: "/admin/audit-log", icon: ClipboardList },
  { labelKey: "AppShell.adminMenu.currencies", href: "/admin/currencies", icon: Coins },
  { labelKey: "AdminPage.pricingTitle", href: "/admin/pricing", icon: Tags },
  { labelKey: "ModuleMenu.crm.orders", href: "/admin/orders", icon: ShoppingCart },
  { labelKey: "ModuleMenu.invoices", href: "/admin/invoices", icon: FileText },
  { labelKey: "ModuleMenu.plugins", href: "/admin/plugins", icon: Puzzle },
];

export function AdminSidebarNav() {
  const pathname = usePathname();
  const t = useTranslations();

  return (
    <nav className="flex flex-col gap-1">
      <p className="px-3 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
        {t("AppShell.adminMenu.title")}
      </p>
      {navItems.map(({ labelKey, href, icon: Icon }) => {
        const isActive = pathname.includes(href);
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              isActive
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {t(labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}
