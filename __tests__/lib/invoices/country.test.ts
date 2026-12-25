import { COUNTRY_CODES, countryCode } from "@/lib/invoices/country";

it("knows every country by its ISO 3166-1 code and by its name in each language of the app", () => {
  expect(COUNTRY_CODES).toHaveLength(249);
  const wrong: string[] = [];
  for (const locale of ["en", "cs", "de", "uk", "nb", "ar", "sv", "hu"]) {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    for (const code of COUNTRY_CODES) {
      const name = names.of(code)!;
      if (countryCode(name) !== code) wrong.push(`${locale} ${name}: ${countryCode(name)}, not ${code}`);
    }
  }
  expect(wrong).toEqual([]);
  expect(COUNTRY_CODES.filter((code) => countryCode(code.toLowerCase()) !== code)).toEqual([]);
});

it.each([
  ["Czech Republic", "CZ"], ["ČR", "CZ"], [" ceska  REPUBLIKA ", "CZ"], ["Česko (CZ)", "CZ"], ["CZE", "CZ"],
  ["Slovak Rep.", "SK"], ["Slovakia (Slovak Republic)", "SK"], ["CR", "CR"],
  ["USA", "US"], ["UK", "GB"], ["Great Britain", "GB"], ["The Netherlands", "NL"],
])("%s is %s", (country, code) => {
  expect(countryCode(country)).toBe(code);
});

// XK, EU, UN and ZZ are no codes of ISO 3166-1
it.each(["Česko (Slovensko)", "Germany (CZ)", "Atlantis", "XK", "EU", "UN", "ZZ", "C", "", "  ", null, undefined])(
  "%p is not a country it knows",
  (country) => {
    expect(countryCode(country)).toBeNull();
  },
);
