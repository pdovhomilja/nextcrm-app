/** ISO 3166-1 alpha-2. */
export const COUNTRY_CODES = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
  "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
  "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
  "UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");

// Beside the names that Intl knows
const OTHER_NAMES: Record<string, string[]> = {
  CZ: [
    "CZE", "Czechia", "Czech Republic", "The Czech Republic", "Czech Rep", "Česko", "Česká republika",
    "Tschechien", "Tschechische Republik", "Чехія", "Чеська Республіка", "Tsjekkia", "Den tsjekkiske republikk",
    "التشيك", "جمهورية التشيك", "Tjeckien", "Tjeckiska republiken", "Csehország", "Cseh Köztársaság",
  ],
  SK: [
    "SVK", "Slovakia", "Slovak Republic", "The Slovak Republic", "Slovak Rep", "Slovensko", "Slovenská republika",
    "Slowakei", "Slowakische Republik", "Словаччина", "Словацька Республіка", "Den slovakiske republikk",
    "سلوفاكيا", "جمهورية سلوفاكيا", "Slovakien", "Slovakiska republiken", "Szlovákia", "Szlovák Köztársaság",
  ],
  GB: ["UK", "Great Britain"],
  NL: ["The Netherlands"],
  US: ["USA", "United States of America"],
};

/** Lower case without diacritics, so "ČESKÁ REPUBLIKA" and "ceska republika" are the same. */
const normalize = (country: string) =>
  country.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

let codes: Map<string, string> | undefined;

/** Codes and names in the languages of the app, built at the first use. */
function knownCountries(): Map<string, string> {
  if (codes) return codes;
  codes = new Map();
  for (const locale of ["en", "cs", "de", "uk", "nb", "ar", "sv", "hu"]) {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    for (const code of COUNTRY_CODES) codes.set(normalize(names.of(code) ?? code), code);
  }
  for (const code of COUNTRY_CODES) {
    for (const name of [code, ...(OTHER_NAMES[code] ?? [])]) codes.set(normalize(name), code);
  }
  return codes;
}

function codeOfName(name: string): string | null {
  const country = name.trim().replace(/\.$/, "");
  // "ČR" is checked with its diacritic: CR is the code of Costa Rica
  if (country.normalize("NFC").toLowerCase() === "čr") return "CZ";
  return knownCountries().get(normalize(country)) ?? null;
}

/** The ISO 3166-1 alpha-2 code of a country entered as free text. Null for a missing or unknown one. */
export function countryCode(country: string | null | undefined): string | null {
  const whole = country ? codeOfName(country) : null; // brackets can be a part of the name: "Myanmar (Burma)"
  if (whole) return whole;
  // "Slovakia (Slovak Republic)", "Česko (CZ)": the name and the one in brackets must be the same country
  const [, name, other] = country?.trim().match(/^([^()]+)(?:\(([^()]+)\))?$/) ?? [];
  const code = name ? codeOfName(name) : null;
  return other && codeOfName(other) !== code ? null : code;
}
