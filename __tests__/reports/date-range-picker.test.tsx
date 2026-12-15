// The custom range puts the days the user picked into the address, in any time zone.
// Jest cannot switch the zone inside a test file: the first test goes red on the old code east of
// Greenwich (TZ=Europe/Prague), the second west of it (TZ=America/New_York); both hold everywhere.
// No DOM test environment in this repo: call the component with a minimal useState and drive the calendars' onSelect.
const slots: unknown[] = [];
let slot = 0;
jest.mock("react", () => {
  const actual = jest.requireActual("react");
  return {
    ...actual,
    useState: (init: unknown) => {
      const i = slot++;
      if (!(i in slots)) slots[i] = typeof init === "function" ? (init as () => unknown)() : init;
      return [slots[i], (v: unknown) => { slots[i] = v; }];
    },
  };
});
const push = jest.fn();
let mockQuery = "";
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/cz/reports/sales",
  useSearchParams: () => new URLSearchParams(mockQuery),
}));
jest.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

import React, { type ReactElement } from "react";
import { DateRangePicker } from "@/components/reports/DateRangePicker";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

type El = ReactElement<Record<string, unknown>>;
const findAll = (node: unknown, match: (p: Record<string, unknown>) => boolean, out: El[] = []): El[] => {
  if (Array.isArray(node)) { node.forEach((n) => findAll(n, match, out)); return out; }
  if (!node || typeof node !== "object" || !("props" in node)) return out;
  const el = node as El;
  if (match(el.props)) out.push(el);
  findAll(el.props.children, match, out);
  return out;
};
const calendars = () => {
  slot = 0;
  return findAll(DateRangePicker(), (p) => p.mode === "single");
};

afterEach(() => {
  slots.length = 0;
  push.mockClear();
});

it("writes the picked days into the address", () => {
  mockQuery = "";
  (calendars()[0].props.onSelect as (d: Date) => void)(new Date(2026, 11, 10));
  (calendars()[1].props.onSelect as (d: Date) => void)(new Date(2026, 11, 20));
  expect(push).toHaveBeenCalledWith("/cz/reports/sales?from=2026-12-10&to=2026-12-20");
});

it("shows the days from the address in the calendars", () => {
  mockQuery = "from=2026-12-10&to=2026-12-20";
  const [from, to] = calendars().map((c) => c.props.selected as Date);
  expect([from.getDate(), to.getDate()]).toEqual([10, 20]);
});
