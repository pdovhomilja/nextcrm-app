import "./globals.css";

import { Inter, Noto_Sans_Arabic } from "next/font/google";

import { ReactNode } from "react";

import { NextIntlClientProvider } from "next-intl";
import { getTranslations, getMessages } from "next-intl/server";

import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { DirectionProvider } from "@/app/providers/DirectionProvider";
import { ThemeProvider } from "@/app/providers/ThemeProvider";
import { getDirection } from "@/i18n/direction";
import { intlLocale, type AppLocale } from "@/i18n/intl-locale";

const inter = Inter({ subsets: ["latin"] });
// Inter has no Arabic glyphs. Not preloaded, so the other locales never fetch it.
const notoSansArabic = Noto_Sans_Arabic({ subsets: ["arabic"], preload: false });

type Props = {
  children: ReactNode;
  params: Promise<{ locale: string }>;
};

export async function generateMetadata(props: Props) {
  const params = await props.params;

  const { locale } = params;

  const t = await getTranslations({ locale, namespace: "RootLayout" });

  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL!),
    title: t("title"),
    description: t("description"),
    openGraph: {
      images: [
        {
          url: "/images/opengraph-image.png",
          width: 1200,
          height: 630,
          alt: t("title"),
        },
      ],
    },
    twitter: {
      cardType: "summary_large_image",
      image: "/images/opengraph-image.png",
      width: 1200,
      height: 630,
      alt: t("title"),
    },
  };
}

export default async function RootLayout(props: Props) {
  const params = await props.params;

  const { locale } = params;

  const { children } = props;

  const messages = await getMessages();
  const t = await getTranslations({ locale, namespace: "AppShell" });
  const dir = getDirection(locale);
  const font = dir === "rtl" ? notoSansArabic : inter;

  return (
    <html lang={intlLocale(locale as AppLocale)} dir={dir} suppressHydrationWarning>
      <body className={font.className + " min-h-screen"}>
        <DirectionProvider dir={dir}>
          <NextIntlClientProvider messages={messages}>
            <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
              {children}
            </ThemeProvider>
          </NextIntlClientProvider>
          <Toaster label={t("notifications")} />
          <SonnerToaster containerAriaLabel={t("notifications")} />
        </DirectionProvider>
      </body>
    </html>
  );
}
