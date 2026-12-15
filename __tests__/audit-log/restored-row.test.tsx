import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/locales/en.json";

// Jest compiles JSX in classic mode, so the component file needs React in scope.
(global as unknown as { React: typeof React }).React = React;

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }), useSearchParams: () => new URLSearchParams() }));

const { AuditAdminTable } = require("@/components/crm/audit-log/AdminTable");
const { withRestoredState } = require("@/lib/audit-log-restored");

// crm#629: a `deleted` row kept its Restore button after the record was restored.
describe("audit log, deleted row after a restore (#629)", () => {
  const deletedAt = new Date("2026-11-29T10:00:00Z");
  const base = {
    entityType: "contact",
    entityId: "c1",
    changes: null,
    user: { id: "u1", name: "Ann", avatar: null },
  };
  const deletedRow = { ...base, id: "e1", action: "deleted", createdAt: deletedAt };

  const render = (entries: unknown[]) =>
    renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en}>
        <AuditAdminTable
          entries={entries as never}
          total={entries.length}
          page={1}
          totalPages={1}
          role="admin"
          onRestore={() => undefined}
        />
      </NextIntlClientProvider>,
    );

  it("still-archived record keeps Restore and no Restored text", () => {
    const [entry] = withRestoredState([deletedRow], [], new Set());
    expect(entry.restored).toBeNull();
    const html = render([entry]);
    expect(html).toContain(">Restore</button>");
    expect(html).not.toContain("Restored");
  });

  it("restored record shows 'Restored <time> by <user>' from the later restored row, no button", () => {
    const [entry] = withRestoredState(
      [deletedRow],
      [{ entityType: "contact", entityId: "c1", createdAt: new Date(Date.now() - 60_000), user: { name: "Bob" } }],
      new Set(["contact:c1"]),
    );
    const html = render([entry]);
    expect(html).toContain("Restored");
    expect(html).toContain("by Bob");
    expect(html).not.toContain(">Restore</button>");
  });

  it("live record with no restored row reads plain 'Restored', no button", () => {
    const [entry] = withRestoredState([deletedRow], [], new Set(["contact:c1"]));
    const html = render([entry]);
    expect(html).toContain("Restored");
    expect(html).not.toContain(" by ");
    expect(html).not.toContain(">Restore</button>");
  });

  it("a restored row from before the delete, or for another record, does not count", () => {
    const [entry] = withRestoredState(
      [deletedRow],
      [
        { entityType: "contact", entityId: "c1", createdAt: new Date("2026-11-28T10:00:00Z"), user: { name: "Old" } },
        { entityType: "lead", entityId: "c1", createdAt: new Date("2026-11-30T10:00:00Z"), user: { name: "Other" } },
      ],
      new Set(),
    );
    expect(entry.restored).toBeNull();
  });

  it("deleted again after a restore: the older row reads Restored, the newer keeps Restore", () => {
    const again = { ...deletedRow, id: "e3", createdAt: new Date("2026-11-30T10:00:00Z") };
    const [older, newer] = withRestoredState(
      [deletedRow, again],
      [{ entityType: "contact", entityId: "c1", createdAt: new Date("2026-11-29T12:00:00Z"), user: { name: "Bob" } }],
      new Set(),
    );
    expect(older.restored).toEqual({ at: new Date("2026-11-29T12:00:00Z"), by: "Bob" });
    expect(newer.restored).toBeNull();
  });

  it("non-deleted rows are untouched", () => {
    const [entry] = withRestoredState([{ ...deletedRow, action: "updated" }], [], new Set(["contact:c1"]));
    expect(entry.restored).toBeNull();
  });
});
