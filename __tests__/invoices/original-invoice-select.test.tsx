// No jsdom here: the field is called as a function, with stand-ins for useState and useEffect.
let slots: unknown[] = [];
let slot = 0;
let effects: (() => unknown)[] = [];
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (initial: unknown) => {
    const i = slot++;
    if (!(i in slots)) slots[i] = initial;
    return [slots[i], (next: unknown) => void (slots[i] = next)];
  },
  useEffect: (run: () => unknown) => void effects.push(run),
}));
jest.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
jest.mock("@/actions/invoices/get-creditable-invoices", () => ({ getCreditableInvoices: jest.fn() }));

import React, { type ReactElement, type ReactNode } from "react";
import { getCreditableInvoices } from "@/actions/invoices/get-creditable-invoices";
import { OriginalInvoiceSelect } from "@/app/[locale]/(routes)/invoices/components/original-invoice-select";
import { Select, SelectItem, SelectValue } from "@/components/ui/select";

(global as { React?: typeof React }).React = React;

type Props = { children?: ReactNode; value?: string; placeholder?: string; role?: string; onValueChange?: (value: string) => void };
function all(node: ReactNode, match: (el: ReactElement<Props>) => boolean): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap((n) => all(n, match));
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as ReactElement<Props>;
  return [...(match(el) ? [el] : []), ...all(el.props.children, match)];
}

const onChange = jest.fn();
const saved = { id: "s", number: "2026-0" };
/** The field after its list was loaded */
async function open(props: Partial<Parameters<typeof OriginalInvoiceSelect>[0]> = {}) {
  slots = [];
  effects = [];
  const render = () => {
    slot = 0;
    return OriginalInvoiceSelect({ accountId: "a1", value: "", onChange, ...props });
  };
  render();
  effects[0]();
  await new Promise((resolve) => setTimeout(resolve));
  const tree = render();
  return {
    pick: all(tree, (el) => el.type === Select)[0].props.onValueChange!,
    options: all(tree, (el) => el.type === SelectItem).map((el) => el.props.value),
    placeholder: all(tree, (el) => el.type === SelectValue)[0].props.placeholder,
    alert: all(tree, (el) => el.props.role === "alert").map((el) => el.props.children),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getCreditableInvoices).mockResolvedValue([{ id: "o1", number: "2026-1", issueDate: "2026-12-01" }]);
});

it("offers the invoices of the customer, and none", async () => {
  const field = await open();
  expect(getCreditableInvoices).toHaveBeenCalledWith("a1");
  expect(field).toMatchObject({ options: ["none", "o1"], placeholder: "originalInvoicePlaceholder", alert: [] });
  field.pick("o1");
  expect(onChange).toHaveBeenLastCalledWith("o1");
  field.pick("none");
  expect(onChange).toHaveBeenLastCalledWith("");
});

it("keeps the saved invoice in the list, once", async () => {
  expect((await open({ value: "s", saved })).options).toEqual(["none", "s", "o1"]);
  expect((await open({ value: "o1", saved: { id: "o1", number: "2026-1" } })).options).toEqual(["none", "o1"]);
});

it("says when the customer has none, and when the list could not be loaded", async () => {
  jest.mocked(getCreditableInvoices).mockResolvedValueOnce([]);
  expect(await open()).toMatchObject({ placeholder: "originalInvoiceEmpty", alert: [] });
  jest.mocked(getCreditableInvoices).mockRejectedValueOnce(new Error("offline"));
  expect(await open({ value: "s", saved })).toMatchObject({ options: ["none", "s"], alert: ["originalInvoiceLoadFailed"] });
});
