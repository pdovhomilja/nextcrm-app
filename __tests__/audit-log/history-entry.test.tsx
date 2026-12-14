import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/locales/en.json";

// Jest compiles JSX in classic mode, so the component files need React in scope.
(global as unknown as { React: typeof React }).React = React;

const { AuditEntry } = require("@/components/crm/audit-log/Entry");

const render = (action: string, changes: unknown) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en}>
      <AuditEntry entry={{ id: "e1", action, changes, createdAt: new Date(), user: null }} />
    </NextIntlClientProvider>,
  );

describe("history tab", () => {
  it("shows the label of a field and keeps its stored name as the title", () => {
    const html = render("updated", [{ field: "accountsIDs", old: "a", new: "b" }]);
    expect(html).toContain('title="accountsIDs">Account:</span>');
  });

  it("calls relations linked and unlinked", () => {
    expect(render("relation_added", null)).toContain(">Linked<");
    expect(render("relation_removed", null)).toContain(">Unlinked<");
  });

  it("shows the values of a change without a field name", () => {
    expect(render("updated", [{ old: "Praha", new: "Brno" }])).toContain("Brno");
  });
});
