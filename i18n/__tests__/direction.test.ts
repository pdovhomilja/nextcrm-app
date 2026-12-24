import { readFileSync } from "fs";

import { routing } from "@/i18n/routing";
import { getDirection } from "@/i18n/direction";

describe("getDirection", () => {
  it("lays Arabic out right to left and every other locale left to right", () => {
    const directions = Object.fromEntries(
      routing.locales.map((locale) => [locale, getDirection(locale)]),
    );
    expect(directions).toEqual({
      en: "ltr",
      cz: "ltr",
      de: "ltr",
      uk: "ltr",
      nb: "ltr",
      ar: "rtl",
      sv: "ltr",
      hu: "ltr",
    });
  });

  it("shares one copy of the Radix direction context with the Radix components", () => {
    // A second version would be a second React context: menus and dialogs would
    // silently fall back to left to right.
    const versions = readFileSync("pnpm-lock.yaml", "utf8").match(
      /@radix-ui\/react-direction@[\d.]+/g,
    );
    expect(new Set(versions).size).toBe(1);
  });
});
