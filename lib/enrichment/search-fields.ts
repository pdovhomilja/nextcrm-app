import { z } from "zod";

// The contact search makes up to two paid searches per custom field, and the texts go into its prompts.
const MAX_FIELDS = 30;
const MAX_NAME = 100;
const MAX_DESCRIPTION = 500;

export const FIELDS_LIMIT = `Maximum ${MAX_FIELDS} fields per request, with names up to ${MAX_NAME} and descriptions up to ${MAX_DESCRIPTION} characters`;

const field = z.object({ name: z.string().max(MAX_NAME), description: z.string().max(MAX_DESCRIPTION).optional() });

/** What the MCP tools take. */
export const searchFields = z.array(field).min(1).max(MAX_FIELDS);

const formFields = z.array(field.extend({ displayName: z.string().max(MAX_NAME).optional() })).max(MAX_FIELDS);

/** For the routes the app calls. */
export const fieldsError = (fields: unknown) => (formFields.safeParse(fields).success ? null : FIELDS_LIMIT);
