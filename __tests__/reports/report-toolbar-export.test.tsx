// An export the server refuses must say so, not save the error answer as a CSV or PDF file.
// No DOM test environment in this repo: call the component with a minimal useState and click the buttons' onClick.
jest.mock("react", () => {
  const actual = jest.requireActual("react");
  return { ...actual, useState: (init: unknown) => [init, () => {}] };
});
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("next-intl", () => {
  const { createTranslator } = jest.requireActual("next-intl");
  const messages = jest.requireActual("@/locales/cz.json");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "cs", messages, namespace }) };
});
jest.mock("@/components/reports/SaveConfigDialog", () => ({ SaveConfigDialog: () => null }));
jest.mock("@/components/reports/ScheduleDialog", () => ({ ScheduleDialog: () => null }));

import React, { type ReactElement } from "react";
import { toast } from "sonner";
import { ReportToolbar } from "@/components/reports/ReportToolbar";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

type El = ReactElement<Record<string, unknown>>;
const buttons = (node: unknown, out: El[] = []): El[] => {
  if (Array.isArray(node)) { node.forEach((n) => buttons(n, out)); return out; }
  if (!node || typeof node !== "object" || !("props" in node)) return out;
  const el = node as El;
  if (typeof el.props.onClick === "function") out.push(el);
  buttons(el.props.children, out);
  return out;
};

const createObjectURL = jest.fn(() => "blob:x");
const click = jest.fn();
beforeAll(() => {
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = jest.fn();
  (global as unknown as { document: object }).document = { createElement: () => ({ click }) };
});
beforeEach(() => jest.clearAllMocks());

const press = async (index: number, response: { ok: boolean; status: number }) => {
  global.fetch = jest.fn(async () => ({ ...response, blob: async () => new Blob(["x"]) })) as never;
  const [csv, pdf] = buttons(ReportToolbar({ category: "sales", currentFilters: "from=2026-01-01" }));
  await ([csv, pdf][index].props.onClick as () => Promise<void>)();
};

it.each([[0, "CSV"], [1, "PDF"]])("says the %s export failed and saves no file when the server refuses", async (index) => {
  await press(index as number, { ok: false, status: 500 });
  expect(toast.error).toHaveBeenCalledWith("Export se nepodařil. Zkuste to prosím znovu.");
  expect(click).not.toHaveBeenCalled();
});

it("still saves the file when the export works", async () => {
  await press(0, { ok: true, status: 200 });
  expect(click).toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});
