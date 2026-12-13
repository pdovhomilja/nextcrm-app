import type { routing } from "./routing";

export type AppLocale = (typeof routing.locales)[number];

/**
 * The app calls Czech "cz": in the URL, the stored user language, the message files and the plugin SDK. Intl knows
 * it only as "cs", so next-intl runs on the Intl code, and useLocale() and getLocale() return that one.
 */
export const intlLocale = (locale: AppLocale) => (locale === "cz" ? "cs" : locale);

/** The app's own code for what useLocale() returns. On the server use getAppLocale(). */
export const appLocale = (locale: string) => (locale === "cs" ? "cz" : locale) as AppLocale;
