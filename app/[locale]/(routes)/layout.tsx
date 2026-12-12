import { getSessionAnyStatus } from "@/lib/auth-server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";

import Header from "./components/Header";
import Footer from "./components/Footer";

import { Metadata } from "next";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "./components/app-sidebar";
import { getTranslations } from "next-intl/server";
import { AvatarProvider } from "@/context/avatar-context";
import { CurrencyProvider } from "@/context/currency-context";
import { getEnabledCurrencies, getDefaultCurrency } from "@/lib/currency";
import type { Locale } from "@nextcrm/plugin-sdk";

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL! || "http://localhost:3000"
  ),
  title: "",
  description: "",
  openGraph: {
    images: [
      {
        url: "/images/opengraph-image.png",
        width: 1200,
        height: 630,
        alt: "",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    images: [
      {
        url: "/images/opengraph-image.png",
        width: 1200,
        height: 630,
        alt: "",
      },
    ],
  },
};

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSessionAnyStatus();

  //console.log(session, "session");

  if (!session) {
    return redirect("/sign-in");
  }

  const user = session?.user;

  if (user?.userStatus === "PENDING") {
    return redirect("/pending");
  }

  if (user?.userStatus === "INACTIVE") {
    return redirect("/inactive");
  }

  // Fetch localization dictionary
  const dict = await getTranslations("ModuleMenu");

  // Extract translations as plain object for client component
  const translations = {
    dashboard: dict("dashboard"),
    crm: {
      title: dict("crm.title"),
      accounts: dict("crm.accounts"),
      opportunities: dict("crm.opportunities"),
      contacts: dict("crm.contacts"),
      leads: dict("crm.leads"),
      contracts: dict("crm.contracts"),
      products: dict("crm.products"),
      priceLists: dict("crm.priceLists"),
      orders: dict("crm.orders"),
      targets: dict("crm.targets"),
      targetLists: dict("crm.targetLists"),
      dashboard: dict("crm.dashboard"),
      myDashboard: dict("crm.myDashboard"),
      overview: dict("crm.overview"),
      approvals: dict("crm.approvals"),
    },
    campaigns: {
      title: dict("campaigns.title"),
      all: dict("campaigns.all"),
      templates: dict("campaigns.templates"),
      targets: dict("campaigns.targets"),
      targetLists: dict("campaigns.targetLists"),
    },
    projects: dict("projects"),
    emails: dict("emails"),
    reports: dict("reports"),
    reportsMenu: {
      dashboard: dict("reportsMenu.dashboard"),
      sales: dict("reportsMenu.sales"),
      leads: dict("reportsMenu.leads"),
      accounts: dict("reportsMenu.accounts"),
      activity: dict("reportsMenu.activity"),
      campaigns: dict("reportsMenu.campaigns"),
      users: dict("reportsMenu.users"),
    },
    documents: dict("documents"),
    invoices: dict("invoices"),
    settings: dict("settings"),
    plugins: dict("plugins"),
  };

  const cookieStore = await cookies();
  const sidebarOpen = cookieStore.get("sidebar_state")?.value !== "false";

  const enabledCurrencies = await getEnabledCurrencies();
  const defaultCurrency = await getDefaultCurrency();
  const cookieCurrency = cookieStore.get("display_currency")?.value;
  const displayCurrency = cookieCurrency && enabledCurrencies.some((c: { code: string }) => c.code === cookieCurrency)
    ? cookieCurrency
    : defaultCurrency;
  const currencyList = enabledCurrencies.map((c: { code: string; name: string; symbol: string }) => ({ code: c.code, name: c.name, symbol: c.symbol }));

  const { getPluginNavItems } = await import("@/lib/plugins/nav");
  const { mapLegacyRole } = await import("@/lib/authz/roles");
  const { getLocale } = await import("next-intl/server");
  const pluginNav = await getPluginNavItems(mapLegacyRole(user?.role), (await getLocale()) as Locale);

  //console.log(typeof build, "build");
  return (
    <AvatarProvider initialAvatar={user?.image}>
    <CurrencyProvider initialCurrency={displayCurrency} currencies={currencyList}>
    <SidebarProvider defaultOpen={sidebarOpen}>
      <AppSidebar
        dict={translations}
        session={session}
        pluginNav={pluginNav}
        appName={process.env.NEXT_PUBLIC_APP_NAME || "NextCRM"}
      />
      <SidebarInset>
        <Header
          id={session.user.id as string}
          lang={session.user.userLanguage as string}
        />
        {/*
          Task Group 3.3: Footer Relocation
          - Footer has been moved inside the scrollable content area
          - This allows the footer to scroll with the page content
          - Footer will appear at the bottom of the content, not fixed at viewport bottom
        */}
        <div className="relative flex flex-col flex-grow overflow-y-auto h-full w-full min-w-0">
          <div className="flex-grow py-5 w-full min-w-0">
            <div className="w-full px-4 min-w-0">
              {children}
            </div>
          </div>
          <Footer />
        </div>
      </SidebarInset>
    </SidebarProvider>
    </CurrencyProvider>
    </AvatarProvider>
  );
}
