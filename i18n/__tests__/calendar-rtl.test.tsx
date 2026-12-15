import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DirectionProvider } from "@radix-ui/react-direction";
import { NextIntlClientProvider } from "next-intl";

// Jest compiles JSX in classic mode, so the component file needs React in scope.
(global as unknown as { React: typeof React }).React = React;

const { Calendar } = require("@/components/ui/calendar");

// react-day-picker mirrors its month arrows only with `navLayout`, which Calendar does not set. `dir` alone
// moves the buttons and leaves both arrows pointing at each other.
const render = (dir: "ltr" | "rtl", locale = dir === "rtl" ? "ar" : "en") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={{}}>
      <DirectionProvider dir={dir}>
        <Calendar month={new Date(2026, 0, 1)} />
      </DirectionProvider>
    </NextIntlClientProvider>
  ).replace(/&gt;/g, ">");

describe("calendar month arrows", () => {
  const arrow = (html: string, button: "previous" | "next") =>
    new RegExp(`<button[^>]*rdp-button_${button}[^>]*><svg[^>]*lucide-chevron-(left|right)`).exec(html)?.[1];

  it.each(["ltr", "rtl"] as const)("%s: each button has one arrow for the rule to turn", (dir) => {
    const html = render(dir);
    expect(arrow(html, "previous")).toBe("left");
    expect(arrow(html, "next")).toBe("right");
  });

  it.each(["previous", "next"])("turns the %s arrow around in right-to-left", (button) => {
    expect(render("rtl")).toContain(String.raw`rtl:**:[.rdp-button\_${button}>svg]:rotate-180`);
  });
});

describe("calendar language", () => {
  it.each([
    ["en", "ltr", "January 2026", "Su"],
    ["cs", "ltr", "leden 2026", "po"],
    ["de", "ltr", "Januar 2026", "Mo"],
    ["ar", "rtl", "يناير 2026", "س"],
  ] as const)("%s: month name and first day of the week", (locale, dir, month, firstDay) => {
    const html = render(dir, locale);
    expect(html).toContain(month);
    expect(/<th [^>]*>([^<]*)</.exec(html)?.[1]).toBe(firstDay);
  });
});
