const toast = { success: jest.fn(), error: jest.fn() };
jest.mock("sonner", () => ({ toast }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: jest.fn() }), useParams: () => ({ taskId: "t1" }) }));
jest.mock("next-intl", () => ({ ...jest.requireActual("next-intl"), useTranslations: (ns: string) => (key: string) => `${ns}.${key}` }));

const assign = jest.fn();
const disconnect = jest.fn();
jest.mock("@/actions/projects/assign-document-to-task", () => ({ assignDocumentToTask: assign, disconnectDocumentFromTask: disconnect }));
jest.mock("@/components/modals/document-view-modal", () => ({ __esModule: true, default: () => null }));

// There is no DOM here: the menu and the field list hand their callbacks to the test.
const menuClicks: (() => Promise<void>)[] = [];
jest.mock("@/components/ui/dropdown-menu", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => children ?? null;
  return new Proxy({}, {
    get: (_target, name) => name === "DropdownMenuItem"
      ? ({ onClick }: { onClick: () => Promise<void> }) => { menuClicks.push(onClick); return null; }
      : Pass,
  });
});
const drawer: { start?: (fields: unknown[]) => Promise<void> } = {};
jest.mock("@/components/ui/sheet", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => children ?? null;
  return { Sheet: Pass, SheetContent: Pass, SheetHeader: Pass, SheetTitle: Pass, SheetDescription: Pass };
});
jest.mock("@/app/[locale]/(routes)/crm/contacts/components/EnrichFieldSelector", () => ({
  EnrichFieldSelector: ({ onStart }: { onStart: (fields: unknown[]) => Promise<void> }) => { drawer.start = onStart; return null; },
}));

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Jest compiles JSX in classic mode, so the component files need React in scope.
(global as unknown as { React: typeof React }).React = React;
const TASK = "@/app/[locale]/(routes)/projects/tasks/viewtask/[taskId]/components";
const row = { original: { id: "d1", document_name: "a.pdf", document_file_url: "u", document_file_mimeType: "application/pdf" } };

beforeEach(() => { jest.clearAllMocks(); menuClicks.length = 0; jest.spyOn(console, "error").mockImplementation(() => {}); });

describe.each([
  ["connect", assign, () => require(`${TASK}/data-table-row-actions`), "connected", "connectFailed"],
  ["disconnect", disconnect, () => require(`${TASK}/data-table-row-actions-tasks`), "disconnected", "disconnectFailed"],
])("%s a document and a task", (_name, action, load, done, failed) => {
  const click = async () => {
    const { DataTableRowActions, DataTableRowActionsTasks } = load();
    renderToStaticMarkup(React.createElement(DataTableRowActions ?? DataTableRowActionsTasks, { row }));
    await menuClicks[0]();
  };

  it("shows a returned error as an error", async () => {
    action.mockResolvedValue({ error: "Forbidden" });
    await click();
    expect(toast.error).toHaveBeenCalledWith("DataTable.errors.forbidden");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("shows a thrown error as an error", async () => {
    action.mockRejectedValue(new Error("offline"));
    await click();
    expect(toast.error).toHaveBeenCalledWith(`ProjectsPage.taskDocuments.${failed}`);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("shows success as success", async () => {
    action.mockResolvedValue({});
    await click();
    expect(toast.success).toHaveBeenCalledWith(`ProjectsPage.taskDocuments.${done}`);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

it("shows a translated text when the enrichment stream reports an error", async () => {
  const { EnrichContactDrawer } = require("@/app/[locale]/(routes)/crm/contacts/[contactId]/components/EnrichContactDrawer");
  const props = { open: true, onOpenChange: jest.fn(), contactId: "c1", contactEmail: "a@example.com", contactCurrentData: {}, onApplied: jest.fn() };
  renderToStaticMarkup(React.createElement(EnrichContactDrawer, props));
  global.fetch = jest.fn().mockResolvedValue(new Response('data: {"type":"error","error":"Firecrawl quota exceeded"}\n\n'));
  await drawer.start!([]);
  expect(toast.error).toHaveBeenCalledWith("Enrichment.drawer.failed");
});
