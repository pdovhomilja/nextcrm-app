import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  // A list of all locales that are supported
  locales: ["en", "cz", "de", "uk", "nb", "ar", "sv"],

  // Used when no locale matches
  defaultLocale: "en",
});
