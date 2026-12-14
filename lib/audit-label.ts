type AuditTranslator = ((key: string) => string) & { has(key: string): boolean; raw(key: string): unknown };

/**
 * The text to show for an action, entity type or field name stored in the audit log. Both spellings of a
 * field (`firstName`, `first_name`) share one label; a key without a label is shown in readable words.
 * `t` is the translator of the `AuditLog` namespace.
 */
export function auditLabel(t: AuditTranslator, kind: "action" | "entity" | "field", key: string): string {
  const name = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  const path = `${kind}.${name}`;
  // Only a plain name can be a label: `name.length` and `constructor` would find something that is not a text.
  if (/^\w+$/.test(name) && t.has(path) && typeof t.raw(path) === "string") return t(path);
  const words = name.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
