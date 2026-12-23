import type { ReactElement, ReactNode } from "react";

// The probability of a sales stage in CRM Settings: the list, and the add and edit dialogs.
// No jsdom here: the dialogs are called as functions with a stand-in for useState.
let slots: unknown[] = [];
let slot = 0;
let mockState = false;
jest.mock("react", () => {
  const react = jest.requireActual("react");
  return {
    ...react,
    useState: (initial: unknown) => {
      if (!mockState) return react.useState(initial);
      const i = slot++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], (next: unknown) => void (slots[i] = next)];
    },
  };
});
jest.mock("next-intl", () => {
  const actual = jest.requireActual("next-intl");
  return { ...actual, useLocale: () => (mockState ? "en" : actual.useLocale()), useTranslations: (ns: string) => (mockState ? (key: string) => key : actual.useTranslations(ns)) };
});
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock("@/app/[locale]/(routes)/admin/crm-settings/_actions/crm-settings", () => ({
  createConfigValue: jest.fn(), updateConfigValue: jest.fn(), deleteConfigValue: jest.fn(),
}));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { Button } from "@/components/ui/button";
import { createConfigValue, updateConfigValue, type ConfigValue, type CrmConfigType } from "@/app/[locale]/(routes)/admin/crm-settings/_actions/crm-settings";
import { ConfigAddDialog } from "@/app/[locale]/(routes)/admin/crm-settings/_components/ConfigAddDialog";
import { ConfigEditDialog } from "@/app/[locale]/(routes)/admin/crm-settings/_components/ConfigEditDialog";
import { ConfigList } from "@/app/[locale]/(routes)/admin/crm-settings/_components/ConfigList";
import { ProbabilityField } from "@/app/[locale]/(routes)/admin/crm-settings/_components/ProbabilityField";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

type Props = Record<string, any>;
function all(node: ReactNode, type: unknown): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap((n) => all(n, type));
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as ReactElement<Props>;
  return [...(el.type === type ? [el] : []), ...all(el.props.children, type)];
}
const draw = (dialog: () => ReactNode) => {
  slot = 0;
  return dialog();
};
const field = (dialog: () => ReactNode) => all(draw(dialog), ProbabilityField)[0]?.props;
const submit = (dialog: () => ReactNode) => all(draw(dialog), "form")[0].props.onSubmit({ preventDefault: () => {} });

beforeEach(() => {
  jest.clearAllMocks();
  slots = [];
  mockState = true;
});

const edit = (currentProbability: number | null, configType: CrmConfigType = "salesStage") => () =>
  ConfigEditDialog({ configType, id: "s1", currentName: "Offer", currentStageKind: "care", currentProbability, open: true, onOpenChange: () => {} });

it.each([[null, ""], [0, "0"], [25, "25"]])("editing starts on the saved value, and saving without a change keeps it: %s", async (saved, shown) => {
  expect(field(edit(saved)).value).toBe(shown);
  await submit(edit(saved));
  expect(updateConfigValue).toHaveBeenCalledWith("salesStage", "s1", "Offer", "care", saved);
});

it.each([["40", 40], ["0", 0], ["", null]])("editing saves what was typed: %p", async (typed, saved) => {
  field(edit(25)).onChange(typed);
  await submit(edit(25));
  expect(updateConfigValue).toHaveBeenCalledWith("salesStage", "s1", "Offer", "care", saved);
});

it("adding saves the value and starts empty again", async () => {
  const add = () => ConfigAddDialog({ configType: "salesStage" });
  expect(field(add).value).toBe("");
  field(add).onChange("60");
  await submit(add);
  expect(createConfigValue).toHaveBeenCalledWith("salesStage", "", null, 60);
  expect(field(add).value).toBe("");
  await submit(add);
  expect(createConfigValue).toHaveBeenLastCalledWith("salesStage", "", null, null);
});

it("other lists have no such field and send nothing", async () => {
  const add = () => ConfigAddDialog({ configType: "leadType" });
  expect(field(add)).toBeUndefined();
  await submit(add);
  slots = [];
  expect(field(edit(null, "leadType"))).toBeUndefined();
  await submit(edit(null, "leadType"));
  expect(createConfigValue).toHaveBeenCalledWith("leadType", "", undefined, undefined);
  expect(updateConfigValue).toHaveBeenCalledWith("leadType", "s1", "Offer", undefined, undefined);
});

it("the edit button hands the saved probability to the dialog, so a new name does not clear it", () => {
  const values = [{ id: "s1", name: "Offer", usageCount: 0, stageKind: null, probability: 25 }];
  const list = () => ConfigList({ configType: "salesStage", values });
  all(draw(list), Button)[0].props.onClick();
  expect(all(draw(list), ConfigEditDialog)[0].props).toMatchObject({ id: "s1", currentName: "Offer", currentProbability: 25 });
});

describe("the list", () => {
  const list = (configType: CrmConfigType, values: Partial<ConfigValue>[], locale = "en", file = locale) => {
    mockState = false;
    return renderToStaticMarkup(
      <NextIntlClientProvider locale={locale} timeZone="Europe/Prague" messages={jest.requireActual(`@/locales/${file}.json`)}>
        <ConfigList configType={configType} values={values.map((v, i) => ({ id: `${i}`, name: `n${i}`, usageCount: 0, ...v }))} />
      </NextIntlClientProvider>,
    );
  };

  it("shows the probability of each sales stage, 0 too, and says when there is none", () => {
    const [, first, second, third] = list("salesStage", [{ probability: 25 }, { probability: 0 }, { probability: null }]).split(/>n\d</);
    expect(first).toContain("Probability 25%");
    expect(second).toContain("Probability 0%");
    expect(third).toContain("No probability");
  });

  it("writes the percentage the way the language does", () => {
    expect(list("salesStage", [{ probability: 25 }], "cs", "cz")).toContain("Pravděpodobnost 25\u00a0%");
  });

  it("shows nothing about it in the other lists", () => {
    expect(list("leadType", [{}])).not.toMatch(/probability/i);
  });
});
