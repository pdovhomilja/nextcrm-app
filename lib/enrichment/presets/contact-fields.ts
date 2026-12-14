import type { PresetField } from "./field-label";

// displayName and description go to the enrichment agent and stay English; the screen shows Enrichment.field.*.
export const CONTACT_PRESET_FIELDS: PresetField[] = [
  { name: "position",         displayName: "Position / Job Title",  description: "The contact's job title or role at their company", type: "string", required: false },
  { name: "website",          displayName: "Company Website",        description: "The company's official website URL", type: "string", required: false },
  { name: "social_linkedin",  displayName: "LinkedIn URL",           description: "The contact's or company's LinkedIn profile URL", type: "string", required: false },
  { name: "social_twitter",   displayName: "Twitter / X URL",        description: "The contact's or company's Twitter/X profile URL", type: "string", required: false },
  { name: "social_facebook",  displayName: "Facebook URL",           description: "The contact's or company's Facebook page URL", type: "string", required: false },
  { name: "social_instagram", displayName: "Instagram URL",          description: "The contact's or company's Instagram profile URL", type: "string", required: false },
  { name: "description", labelKey: "company_description",      displayName: "Company Description",    description: "A brief description of what the company does", type: "string", required: false },
  { name: "office_phone",     displayName: "Office Phone",           description: "The company or contact's office phone number", type: "string", required: false },
  { name: "mobile_phone",     displayName: "Mobile Phone",           description: "The contact's mobile phone number", type: "string", required: false },
];
