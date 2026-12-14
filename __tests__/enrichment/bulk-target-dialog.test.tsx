// What the bulk target dialog offers, and what it and Retry send.
import React from "react";
(global as { React?: typeof React }).React = React;
import { renderToStaticMarkup } from "react-dom/server";

const clicks: Array<() => unknown> = [];
jest.mock("next-intl", () => ({ useTranslations: () => (key: string, values?: { count?: number }) => (values?.count === undefined ? key : `${key}:${values.count}`) }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/app/components/NoApiKeyDialog", () => ({ NoApiKeyDialog: () => null }));
jest.mock("@/components/ui/dialog", () => {
  const Plain = ({ children }: { children: unknown }) => children;
  return { Dialog: Plain, DialogContent: Plain, DialogHeader: Plain, DialogTitle: Plain, DialogDescription: Plain };
});
jest.mock("@/components/ui/checkbox", () => ({
  Checkbox: ({ id, checked }: { id: string; checked: boolean }) => <input type="checkbox" id={id} defaultChecked={checked} />,
}));
jest.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick }: { children: unknown; onClick: () => unknown }) => { clicks.push(onClick); return <button>{children as string}</button>; },
}));

import { BulkEnrichTargetsModal } from "@/app/[locale]/(routes)/campaigns/targets/components/BulkEnrichTargetsModal";
import { EnrichFieldSelector } from "@/app/[locale]/(routes)/crm/contacts/components/EnrichFieldSelector";
import { RetryEnrichmentButton } from "@/app/[locale]/(routes)/campaigns/targets/enrichment/RetryEnrichmentButton";

const FILLABLE = ["company_website", "social_linkedin", "social_x", "company_phone", "city", "industry", "employees", "description"];
const sent = () => JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
const names = () => sent().fields.map((f: { name: string }) => f.name);

beforeEach(() => {
  clicks.length = 0;
  global.fetch = jest.fn().mockResolvedValue(new Response("{}"));
});

describe("bulk target dialog", () => {
  const render = () => renderToStaticMarkup(<BulkEnrichTargetsModal targetIds={["t1"]} open onOpenChange={jest.fn()} />);

  it("offers only what the job can fill, and contacts as an option that is off", () => {
    const boxes = Array.from(render().matchAll(/<input type="checkbox" id="(\w+)"( checked="")?/g)).map((m) => [m[1], Boolean(m[2])]);
    const on = ["company_website", "social_linkedin", "industry", "description"];
    expect(boxes).toEqual([...FILLABLE.map((name) => [name, on.includes(name)]), ["contacts", false]]);
  });

  it("has no custom field box and does not name Firecrawl; the contact dialog keeps both", () => {
    const html = render();
    expect(html).not.toMatch(/fields\.custom|fields\.intro/);
    expect(renderToStaticMarkup(<EnrichFieldSelector onStart={jest.fn()} />)).toMatch(/fields\.intro[\s\S]*fields\.customTitle/);
  });

  it("does not count contacts as a field on the button", () => {
    const html = renderToStaticMarkup(<EnrichFieldSelector forTargets presetFields={[]} defaultSelected={["contacts"]} onStart={jest.fn()} />);
    expect(html).toContain("fields.start:0");
  });

  it("sends the ticked fields, without contacts", async () => {
    render();
    await clicks.at(-1)!();
    expect(names()).toEqual(["company_website", "social_linkedin", "industry", "description"]);
  });
});

describe("retry of a target job", () => {
  const retry = async (fields: string[]) => {
    renderToStaticMarkup(<RetryEnrichmentButton targetId="t1" fields={fields} />);
    await clicks[0]();
    return names();
  };

  it("repeats the stored choice", async () => {
    expect(await retry(["city", "contacts"])).toEqual(["city", "contacts"]);
  });

  it("asks for everything when the job was started without a choice", async () => {
    expect(await retry([])).toEqual([...FILLABLE, "contacts"]);
  });
});
