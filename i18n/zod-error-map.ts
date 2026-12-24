import type { z } from "zod";

type Translate = (key: string, values?: Record<string, number>) => string;

/**
 * Zod's own English messages in the user's language, for checks that set no message of their own
 * (a message given in the schema wins). Pass it per parse: `schema.safeParse(data, { error: zodErrorMap(t) })`,
 * with `t` the translator of the `Validation` namespace. Issues it does not know keep zod's message.
 */
export const zodErrorMap =
  (t: Translate): z.core.$ZodErrorMap =>
  (issue) => {
    switch (issue.code) {
      case "invalid_type":
        return issue.input === undefined || issue.input === null ? t("required") : t("invalid");
      case "too_small": {
        const n = Number(issue.minimum);
        if (issue.origin === "string") {
          if (issue.exact) return t("exactLength", { n });
          return n <= 1 ? t("required") : t("tooShort", { n });
        }
        if (issue.origin === "number" || issue.origin === "int") return issue.inclusive ? t("min", { n }) : t("greaterThan", { n });
        return undefined;
      }
      case "too_big": {
        const n = Number(issue.maximum);
        if (issue.origin === "string") return issue.exact ? t("exactLength", { n }) : t("tooLong", { n });
        if (issue.origin === "number" || issue.origin === "int") return issue.inclusive ? t("max", { n }) : t("lessThan", { n });
        return undefined;
      }
      case "invalid_format":
        if (issue.format === "email") return t("email");
        if (issue.format === "url") return t("url");
        return t("invalid");
      case "invalid_value":
        return t("option");
      case "custom":
        return issue.params?.check === "amount" ? t("amount") : undefined;
      default:
        return undefined;
    }
  };
