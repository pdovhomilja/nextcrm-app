import type { ReactNode } from "react";

/**
 * The text with each value in its own `<bdi>`. After right-to-left text a browser reorders the digit groups of
 * a date, phone number or signed amount; `<bdi>` keeps them together and, unlike isolate characters, adds
 * nothing to what people copy. Pass first a value that contains another one. Same as the core's `i18n/isolate.tsx`,
 * which a plugin may not import.
 */
export function isolate(text: string, ...values: string[]): ReactNode {
  const parts: ReactNode[] = [text];
  values.forEach((value, n) => {
    const i = parts.findIndex((part) => typeof part === "string" && part.includes(value));
    if (!value || i < 0) return;
    const [before, ...after] = (parts[i] as string).split(value);
    parts.splice(i, 1, before, <bdi key={n}>{value}</bdi>, after.join(value));
  });
  return parts;
}
