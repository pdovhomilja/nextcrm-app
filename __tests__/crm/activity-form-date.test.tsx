/** @jest-environment ./__tests__/crm/prague-environment.ts */
// The date in the activity form is the user's local time. No DOM here: the form is called directly with a stand-in
// for useState (pattern from WizardShell.test.tsx).
const slots: unknown[] = [];
let slot = 0;
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (init: unknown) => {
    const i = slot++;
    if (!(i in slots)) slots[i] = typeof init === "function" ? (init as () => unknown)() : init;
    return [slots[i], (v: unknown) => { slots[i] = v; }];
  },
}));
jest.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/actions/crm/activities/create-activity", () => ({ createActivity: jest.fn(async () => ({ data: {} })) }));
jest.mock("@/actions/crm/activities/update-activity", () => ({ updateActivity: jest.fn(async () => ({ data: {} })) }));

import React, { type ReactElement } from "react";
import { createActivity } from "@/actions/crm/activities/create-activity";
import { updateActivity } from "@/actions/crm/activities/update-activity";
import { ActivityForm } from "@/components/crm/activities/ActivityForm";

// Jest compiles JSX in classic mode, so the component file needs React in scope.
(global as unknown as { React: typeof React }).React = React;

type El = ReactElement<Record<string, any>>;
const all = (node: unknown): El[] =>
  Array.isArray(node) ? node.flatMap(all) : React.isValidElement(node) ? [node as El, ...all((node as El).props.children)] : [];
const render = (date?: string) => {
  slot = 0;
  const activity = date && { id: "a1", type: "meeting", title: "Demo", description: null, date: new Date(date), duration: 30, outcome: null, status: "scheduled", metadata: null, links: [] };
  const form = all(ActivityForm({ open: true, onOpenChange: jest.fn(), entityType: "contact", entityId: "c1", activity: (activity || undefined) as never, onSaved: jest.fn() }));
  return {
    field: (id: string) => form.find((el) => el.props.id === id)!.props,
    submit: () => form.find((el) => el.type === "form")!.props.onSubmit({ preventDefault: jest.fn() }),
  };
};
const type = (id: string, value: string, date?: string) => render(date).field(id).onChange({ target: { value } });
const saved = () => (updateActivity as jest.Mock).mock.calls[0][0];

beforeEach(() => {
  slots.length = 0;
  jest.clearAllMocks();
});

it("runs in the Czech time zone", () => {
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("Europe/Prague");
});

describe.each([
  ["summer", "2027-07-20T10:00:42.123Z", "2027-07-20T12:00", "2027-07-20T14:30", "2027-07-20T12:30:00.000Z"],
  ["winter", "2027-01-20T11:00:42.123Z", "2027-01-20T12:00", "2027-01-20T14:30", "2027-01-20T13:30:00.000Z"],
  // 02:30 happens twice that night; this is the second one.
  ["the night the clocks go back", "2027-10-31T01:30:42.123Z", "2027-10-31T02:30", "2027-10-31T14:30", "2027-10-31T13:30:00.000Z"],
])("a meeting in %s", (_label, stored, shown, typed, moved) => {
  it("is shown in local time and keeps its exact time when only the notes change", async () => {
    expect(render(stored).field("activity-date").value).toBe(shown);
    type("activity-description", "Bring the offer", stored);
    await render(stored).submit();
    expect(saved().description).toBe("Bring the offer");
    expect(saved().date.toISOString()).toBe(stored);
  });

  it("is saved at the local time typed in", async () => {
    type("activity-date", typed, stored);
    await render(stored).submit();
    expect(saved().date.toISOString()).toBe(moved);
  });
});

it("a new activity is saved at the local time typed in", async () => {
  expect(render().field("activity-date").value).toBe("");
  type("activity-title", "Demo");
  type("activity-date", "2027-07-20T14:30");
  await render().submit();
  expect((createActivity as jest.Mock).mock.calls[0][0].date.toISOString()).toBe("2027-07-20T12:30:00.000Z");
});
