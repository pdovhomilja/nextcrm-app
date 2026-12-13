jest.mock("@/app/[locale]/globals.css", () => ({}));
jest.mock("next/font/google", () => ({ Inter: () => ({}), Noto_Sans_Arabic: () => ({}) }));
jest.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key, getMessages: async () => ({}) }));
jest.mock("@/components/ui/toaster", () => ({ Toaster: () => null }));
jest.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));
jest.mock("@/app/providers/ThemeProvider", () => ({ ThemeProvider: () => null }));

import * as React from "react";
import RootLayout from "@/app/[locale]/layout";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

it.each([["cz", "cs"], ["de", "de"], ["ar", "ar"]])("the page /%s says its language is %s", async (locale, lang) => {
  const html = await RootLayout({ children: null, params: Promise.resolve({ locale }) });
  expect(html.props.lang).toBe(lang);
});
