import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { zodErrorMap } from "@/i18n/zod-error-map";

export type FieldErrors<T> = {
  [K in keyof T]?: string[];
};

export type ActionState<TInput, TOutput> = {
  fieldErrors?: FieldErrors<TInput>;
  error?: string | null;
  data?: TOutput;
};

export const createSafeAction = <TInput, TOutput>(
  schema: z.Schema<TInput>,
  handler: (validatedData: TInput) => Promise<ActionState<TInput, TOutput>>
) => {
  return async (data: TInput): Promise<ActionState<TInput, TOutput>> => {
    const validationResult = schema.safeParse(data);
    if (!validationResult.success) {
      // Parsed again only to word the messages in the user's language; what is checked does not change.
      const t = await getTranslations("Validation");
      const translated = schema.safeParse(data, { error: zodErrorMap(t) });
      return {
        fieldErrors: (translated.error ?? validationResult.error).flatten()
          .fieldErrors as FieldErrors<TInput>,
      };
    }

    return handler(validationResult.data);
  };
};
