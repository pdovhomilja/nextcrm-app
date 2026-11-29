/** Target fields a caller may set: the target form's fields. A key left out is not touched. */
export interface TargetInput {
  first_name?: string;
  last_name?: string;
  email?: string;
  mobile_phone?: string;
  office_phone?: string;
  company?: string;
  company_website?: string;
  personal_website?: string;
  position?: string;
  social_x?: string;
  social_linkedin?: string;
  social_instagram?: string;
  social_facebook?: string;
  personal_email?: string;
  company_email?: string;
  company_phone?: string;
  city?: string;
  country?: string;
  industry?: string;
  employees?: string;
  description?: string;
  status?: boolean;
}

/**
 * The keys of TargetInput, as a record so the compiler keeps the two in step. The service copies only
 * these keys from its input, so a caller cannot write the unsubscribe flag, tags, notes, the conversion
 * links, the creator or deletedAt through it; those have writers of their own.
 */
const FIELDS: Record<keyof TargetInput, true> = {
  first_name: true, last_name: true, email: true, mobile_phone: true, office_phone: true, company: true,
  company_website: true, personal_website: true, position: true, social_x: true, social_linkedin: true,
  social_instagram: true, social_facebook: true, personal_email: true, company_email: true, company_phone: true,
  city: true, country: true, industry: true, employees: true, description: true, status: true,
};
export const TARGET_FIELDS = Object.keys(FIELDS) as (keyof TargetInput)[];

export type TargetErrorCode = "forbidden";

/** Domain error; each caller maps it to its own response. */
export class TargetError extends Error {
  constructor(public readonly code: TargetErrorCode, message?: string) {
    super(message ?? code);
    this.name = "TargetError";
  }
}
