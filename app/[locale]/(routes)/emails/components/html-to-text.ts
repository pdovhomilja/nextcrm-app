/**
 * The plain text of an HTML mail body, for quoting it in the compose field (browser only).
 * DOMParser builds an inert document: nothing in it runs or loads. Scripts, styles and other non-text parts are
 * removed; blocks, list items, table rows and headings end with a line break, table cells with a tab.
 * The result is text, never HTML.
 */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, template, noscript, title, head").forEach((el) => el.remove());
  doc.querySelectorAll("br").forEach((el) => el.replaceWith("\n"));
  doc.querySelectorAll("p, div, li, tr, h1, h2, h3, h4, h5, h6, blockquote").forEach((el) => el.append("\n"));
  doc.querySelectorAll("td, th").forEach((el) => el.append("\t"));
  return (doc.body?.textContent ?? "")
    .replace(/\t+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
