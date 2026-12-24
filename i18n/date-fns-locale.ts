import { ar, cs, de, enUS, hu, nb, sv, uk, type Locale } from "date-fns/locale";
import { appLocale, type AppLocale } from "./intl-locale";

const LOCALES: Record<AppLocale, Locale> = { en: enUS, cz: cs, de, uk, nb, ar, sv, hu };

/** The date-fns locale for an app locale, for texts such as "3 days ago". */
export const dateFnsLocale = (locale: string): Locale => LOCALES[appLocale(locale)] ?? enUS;
