import { getLocale } from "next-intl/server";
import { appLocale } from "./intl-locale";

/** The locale of the request as the app names it ("cz" for Czech). */
export const getAppLocale = async () => appLocale(await getLocale());
