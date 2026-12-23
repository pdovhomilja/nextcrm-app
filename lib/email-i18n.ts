import { createTranslator } from "next-intl";
import { getDirection } from "@/i18n/direction";
import { intlLocale, type AppLocale } from "@/i18n/intl-locale";
import en from "@/locales/en.json";
import cz from "@/locales/cz.json";
import de from "@/locales/de.json";
import uk from "@/locales/uk.json";
import nb from "@/locales/nb.json";
import ar from "@/locales/ar.json";
import sv from "@/locales/sv.json";
import hu from "@/locales/hu.json";

const MESSAGES: Record<AppLocale, typeof en> = { en, cz, de, uk, nb, ar, sv, hu };

/**
 * Texts for a notification mail in the recipient's stored language (NotificationEmails in the locale files),
 * English when it is missing or not one the app has. `lang` and `dir` go on the mail's <Html>.
 */
export function emailTranslator(language: string | null | undefined) {
  const locale: AppLocale = language && Object.hasOwn(MESSAGES, language) ? (language as AppLocale) : "en";
  const t = createTranslator({ locale: intlLocale(locale), messages: MESSAGES[locale], namespace: "NotificationEmails" });
  return { t, lang: intlLocale(locale), dir: getDirection(locale) };
}
