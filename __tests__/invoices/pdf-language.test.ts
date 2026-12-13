import { getPdfStrings, invoicePdfLanguage, pdfLanguageForCountry } from "@/lib/invoices/pdf/i18n";

it.each([
  ["cz", "Faktura", "Datum splatnosti"],
  ["en", "Invoice", "Due Date"],
])("invoice texts in %s", (language, title, dueDate) => {
  expect(getPdfStrings(language)).toMatchObject({ invoice: title, dueDate });
});

describe("the PDF language for a customer's country", () => {
  // The country is free text. The account form fills in the name in the user's language,
  // the ERP connectors write the ISO code.
  it.each([
    "CZ", "cz", "CZE", "Czechia", "Czech Republic", "The Czech Republic", "CZECH REPUBLIC", " Česko ", "ceska republika",
    "Česká republika", "ČR", "Tschechien", "Tschechische Republik", "Чехія", "Чеська Республіка", "Tsjekkia", "التشيك",
    "SK", "SVK", "Slovakia", "Slovak Republic", "Slovensko", "Slovenská republika", "Slowakei", "Словаччина", "سلوفاكيا",
  ])("is Czech for %s", (country) => {
    expect(pdfLanguageForCountry(country)).toBe("cz");
  });

  it("is Czech for every name the account form can fill in", () => {
    for (const locale of ["en", "cs", "de", "uk", "nb", "ar"]) {
      const names = new Intl.DisplayNames([locale], { type: "region" });
      expect([locale, pdfLanguageForCountry(names.of("CZ")), pdfLanguageForCountry(names.of("SK"))]).toEqual([locale, "cz", "cz"]);
    }
  });

  // CR and SR are the ISO codes of Costa Rica and Suriname
  it.each(["Germany", "Slovenia", "Slovinsko", "SI", "CR", "SR", "Česko-německá", "", "   ", "?", null, undefined])(
    "is English for %p",
    (country) => {
      expect(pdfLanguageForCountry(country)).toBe("en");
    },
  );
});

describe("the PDF language of an invoice", () => {
  const czech = { billing_country: "Česko" };

  it("is the one chosen on the invoice", () => {
    expect(invoicePdfLanguage({ status: "DRAFT", pdfLanguage: "en", account: czech })).toBe("en");
    expect(invoicePdfLanguage({ status: "PAID", pdfLanguage: "cz", account: null })).toBe("cz");
  });

  it("follows the customer's country while a draft has none", () => {
    expect(invoicePdfLanguage({ status: "DRAFT", pdfLanguage: null, account: czech })).toBe("cz");
    expect(invoicePdfLanguage({ status: "DRAFT", pdfLanguage: null, account: { billing_country: "Austria" } })).toBe("en");
  });

  // Every PDF made before invoices had a language is in English
  it("stays English for an invoice issued before the field existed", () => {
    expect(invoicePdfLanguage({ status: "PAID", pdfLanguage: null, account: czech })).toBe("en");
  });
});
