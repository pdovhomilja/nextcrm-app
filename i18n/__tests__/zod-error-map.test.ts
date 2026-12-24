import { createTranslator } from "next-intl";
import { z } from "zod";
import { amountText } from "@/lib/amount";
import { zodErrorMap } from "@/i18n/zod-error-map";
import { intlLocale } from "@/i18n/intl-locale";
import ar from "@/locales/ar.json";
import cz from "@/locales/cz.json";
import de from "@/locales/de.json";
import en from "@/locales/en.json";
import nb from "@/locales/nb.json";
import sv from "@/locales/sv.json";
import hu from "@/locales/hu.json";
import uk from "@/locales/uk.json";

const MESSAGES = { en, cz, de, uk, nb, ar, sv, hu };
const map = (locale: keyof typeof MESSAGES) =>
  zodErrorMap(createTranslator({ locale: intlLocale(locale), messages: MESSAGES[locale] as never, namespace: "Validation" as never }) as never);

const schema = z.object({
  title: z.string().min(3).max(5),
  name: z.string().min(1),
  currency: z.string().length(3),
  email: z.string().email(),
  website: z.string().url(),
  quantity: z.number().min(1).max(1000),
  price: z.number().positive(),
  status: z.enum(["ACTIVE", "PENDING"]),
  missing: z.string(),
  labelled: z.string().min(2, "Own message"),
  value: amountText,
});
const messages = (locale: keyof typeof MESSAGES, data: unknown) => {
  const result = schema.safeParse(data, { error: map(locale) });
  return result.success ? {} : result.error.flatten().fieldErrors;
};
const bad = { title: "ab", name: "", currency: "EURO", email: "x", website: "x", quantity: 0, price: 0, status: "X", labelled: "a", value: "1,250" };

describe("zodErrorMap", () => {
  it("says in Czech what each failed check needs", () => {
    expect(messages("cz", bad)).toEqual({
      title: ["Zadejte alespoň 3 znaky."],
      name: ["Toto pole je povinné."],
      currency: ["Zadejte přesně 3 znaky."],
      email: ["Zadejte platnou e-mailovou adresu."],
      website: ["Zadejte platnou adresu URL."],
      quantity: ["Zadejte alespoň 1."],
      price: ["Zadejte číslo větší než 0."],
      status: ["Vyberte jednu z možností."],
      missing: ["Toto pole je povinné."],
      labelled: ["Own message"],
      value: ["Zadejte jen číslo bez oddělovačů tisíců, například 1250,50."],
    });
  });

  it("counts characters and formats numbers in the user's language", () => {
    expect(messages("cz", { ...bad, title: "abcdefgh", quantity: 5000 })).toMatchObject({ title: ["Zadejte nejvýše 5 znaků."], quantity: ["Zadejte nejvýše 1\u00a0000."] });
    expect(messages("de", { ...bad, quantity: 5000 })).toMatchObject({ quantity: ["Geben Sie höchstens 1.000 ein."] });
  });

  it.each(Object.keys(MESSAGES) as (keyof typeof MESSAGES)[])("never shows zod's English default in %s", (locale) => {
    const all = Object.values(messages(locale, bad)).flat();
    expect(all).toHaveLength(11);
    for (const m of all) expect(m).not.toMatch(/Too small|Too big|Invalid (input|email|URL|option)|expected/);
  });
});
