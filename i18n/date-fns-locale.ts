import { ar, cs, de, enUS, nb, uk, type Locale } from "date-fns/locale";
import type { routing } from "./routing";

const LOCALES: Record<(typeof routing.locales)[number], Locale> = { en: enUS, cz: cs, de, uk, nb, ar };

/** The date-fns locale for an app locale, for texts such as "3 days ago". */
export const dateFnsLocale = (locale: string): Locale => LOCALES[locale as keyof typeof LOCALES] ?? enUS;
