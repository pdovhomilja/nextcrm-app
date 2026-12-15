import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { crm_AuditLog_Action } from "@prisma/client";
import en from "@/locales/en.json";

// Jest compiles JSX in classic mode, so the component file needs React in scope.
(global as unknown as { React: typeof React }).React = React;

const push = jest.fn();
let query = "";
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/en/admin/audit-log",
  useSearchParams: () => new URLSearchParams(query),
  redirect: jest.fn(),
}));
jest.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
jest.mock("@/lib/auth-server", () => ({ getSession: async () => ({ user: { id: "a1", role: "admin" } }) }));
const getAuditLogAdmin = jest.fn(async (_filters: unknown) => ({ data: [], total: 0, page: 1, totalPages: 1 }));
jest.mock("@/actions/crm/audit-log/get-audit-log-admin", () => ({ getAuditLogAdmin: (filters: unknown) => getAuditLogAdmin(filters) }));
jest.mock("@/components/crm/audit-log/AdminPageClient", () => ({ AdminAuditLogClient: () => null }));

// Keeps the props of each button by its text
const buttons: Record<string, { onClick: () => void }> = {};
jest.mock("@/components/ui/button", () => ({
  Button: (props: { children: string; onClick: () => void }) => {
    buttons[props.children] = props;
    return <button>{props.children}</button>;
  },
}));
jest.mock("@/components/ui/select", () => {
  const Plain = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
  return {
    Select: Plain, SelectContent: Plain, SelectTrigger: Plain, SelectValue: () => null,
    SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
  };
});

const { AuditAdminTable } = require("@/components/crm/audit-log/AdminTable");
const { AdminFilters } = require("@/components/crm/audit-log/AdminFilters");
const { default: AuditLogPage } = require("@/app/[locale]/(routes)/admin/audit-log/page");

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(<NextIntlClientProvider locale="en" messages={en}>{node}</NextIntlClientProvider>);

const entry = (entityType: string) => ({
  id: entityType, entityType, entityId: "x", action: "deleted", changes: null, createdAt: new Date(), user: null, restored: null,
});

describe("admin audit log", () => {
  it("keeps the filters when paging", () => {
    query = "entityType=contact&action=deleted&dateFrom=2026-12-01&dateTo=2026-12-14&page=2";
    render(<AuditAdminTable entries={[]} total={200} page={2} totalPages={4} role="admin" />);
    buttons.Next.onClick();
    buttons.Previous.onClick();
    const filters = "entityType=contact&action=deleted&dateFrom=2026-12-01&dateTo=2026-12-14";
    expect(push.mock.calls).toEqual([[`?${filters}&page=3`], [`?${filters}&page=1`]]);
  });

  it("shows whole days, from and to included, in UTC", async () => {
    await AuditLogPage({ searchParams: Promise.resolve({ dateFrom: "2026-12-14", dateTo: "2026-12-14" }) });
    expect(getAuditLogAdmin).toHaveBeenCalledWith(expect.objectContaining({
      dateFrom: new Date("2026-12-14T00:00:00.000Z"),
      dateTo: new Date("2026-12-14T23:59:59.999Z"),
    }));
  });

  it("offers every action and every entity type as a filter", () => {
    const options = Array.from(render(<AdminFilters />).matchAll(/<option value="(\w+)">([^<]+)</g), (m) => m[1]);
    expect(options).toEqual(expect.arrayContaining(Object.values(crm_AuditLog_Action)));
    expect(options).toEqual(expect.arrayContaining(Object.keys(en.AuditLog.entity)));
  });

  it.each(["account", "contact", "lead", "opportunity", "contract", "target", "target_list", "product"])(
    "offers Restore for a deleted %s", (type) => {
      expect(render(<AuditAdminTable entries={[entry(type)]} total={1} page={1} totalPages={1} role="admin" onRestore={jest.fn()} />)).toContain(">Restore<");
    },
  );

  it.each(["order", "price_list", "user", "account_product", "product_category"])("offers no Restore for a deleted %s", (type) => {
    expect(render(<AuditAdminTable entries={[entry(type)]} total={1} page={1} totalPages={1} role="admin" onRestore={jest.fn()} />)).not.toContain(">Restore<");
  });
});
