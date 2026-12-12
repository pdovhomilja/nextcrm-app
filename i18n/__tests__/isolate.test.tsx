import { execSync } from "node:child_process";
import fs from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isolate } from "@/i18n/isolate";
import { isolate as odooIsolate } from "@/plugins/odoo-connector/ui/isolate";
import { isolate as oxoIsolate } from "@/plugins/oxo-erp-connector/ui/isolate";

// Jest compiles JSX in classic mode, so the component files need React in scope.
(global as unknown as { React: typeof React }).React = React;

const html = (node: React.ReactNode) => renderToStaticMarkup(<>{node}</>);

// After Arabic text a browser paints 2026-01-15 as 15-01-2026 and +966 11 234 50 as 50 234 11 966+.
// Each connector keeps its own copy: a plugin may not import from the core.
describe.each([["core", isolate], ["odoo-connector", odooIsolate], ["oxo-erp-connector", oxoIsolate]])("isolate (%s)", (_name, fn) => {
  it("wraps each value in its own bdi", () => {
    expect(html(fn("الفاتورة INV/7 · تستحق 2026-01-15 · -12.50", "2026-01-15", "-12.50")))
      .toBe("الفاتورة INV/7 · تستحق <bdi>2026-01-15</bdi> · <bdi>-12.50</bdi>");
  });

  it("does not look for a value inside one that came before it", () => {
    expect(html(fn("INV/2026/0012 · 0", "INV/2026/0012", "0"))).toBe("<bdi>INV/2026/0012</bdi> · <bdi>0</bdi>");
  });

  it("adds no characters to the text", () => {
    const text = "Approved on 2026-01-15";
    expect(html(fn(text, "2026-01-15")).replace(/<\/?bdi>/g, "")).toBe(text);
  });

  it("leaves the text alone when a value is not in it", () => {
    expect(html(fn("Waiting", "2026-01-15", ""))).toBe("Waiting");
  });
});

// Dates from Intl (formatDay, next-intl) carry their own marks or month names and read correctly without it.
it("isolates every raw date put into a message", () => {
  const files = execSync("git ls-files app components plugins", { encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".tsx"));
  const bare = files.flatMap((file) =>
    fs.readFileSync(file, "utf8").split("\n")
      .filter((line) => /\bt\("[^"]+", \{ date: /.test(line) && !/isolate\(|formatDay\(/.test(line))
      .map((line) => `${file}: ${line.trim()}`)
  );
  expect(bare).toEqual([]);
});
