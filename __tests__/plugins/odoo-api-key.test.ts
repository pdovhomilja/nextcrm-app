import { parseStoredSettings } from "@/lib/plugins/settings";
import { secretsSchema } from "@/plugins/odoo-connector/settings";

const KEY = "0123456789abcdef0123456789abcdef01234567";

describe("Odoo API key", () => {
  it("is saved without the spaces and line breaks around it", () => {
    expect(secretsSchema.parse({ apiKey: ` ${KEY}\n` })).toEqual({ apiKey: KEY });
  });

  it.each(["", "  ", "two words", "two\nlines", "tab\tkey", "klíč"])("refuses %j and says why", (apiKey) => {
    const result = secretsSchema.safeParse({ apiKey });
    expect(result.error?.issues.map((i) => i.message)).toEqual(["An Odoo API key: letters, digits and symbols, no spaces or line breaks"]);
  });

  // Stored keys are read through the same schema on every run.
  it("already stored keeps working, also with spaces around it", () => {
    const warn = jest.fn();
    expect(parseStoredSettings(secretsSchema, { apiKey: KEY }, warn)).toEqual({ apiKey: KEY });
    expect(parseStoredSettings(secretsSchema, { apiKey: `${KEY}\n` }, warn)).toEqual({ apiKey: KEY });
    expect(warn).not.toHaveBeenCalled();
  });

  it("already stored but malformed counts as not set, and the warning names only the field", () => {
    const warn = jest.fn();
    expect(parseStoredSettings(secretsSchema, { apiKey: "two\nlines" }, warn)).toEqual({});
    expect(warn.mock.calls).toEqual([["Stored settings invalid; using defaults for: apiKey", { fields: ["apiKey"] }]]);
  });
});
