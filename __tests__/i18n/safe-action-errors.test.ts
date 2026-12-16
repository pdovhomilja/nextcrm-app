jest.mock("next-intl/server", () => {
  const { createTranslator } = jest.requireActual("next-intl");
  const cz = jest.requireActual("@/locales/cz.json");
  return { getTranslations: async (namespace: string) => createTranslator({ locale: "cs", messages: cz, namespace }) };
});

import { z } from "zod";
import { createSafeAction } from "@/lib/create-safe-action";

const handler = jest.fn(async (data: { title: string }) => ({ data }));
const action = createSafeAction(z.object({ title: z.string().min(3), currency: z.string().length(3) }), handler as never);

describe("createSafeAction", () => {
  it("returns the field errors in the user's language", async () => {
    expect(await action({ title: "ab", currency: "EURO" } as never)).toEqual({
      fieldErrors: { title: ["Zadejte alespoň 3 znaky."], currency: ["Zadejte přesně 3 znaky."] },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("still passes valid data to the handler", async () => {
    expect(await action({ title: "abc", currency: "EUR" } as never)).toEqual({ data: { title: "abc", currency: "EUR" } });
  });
});
