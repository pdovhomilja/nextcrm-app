// Invoice dates are calendar days kept as UTC times; the form and the PDF read the UTC day.
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { InvoicesTable } from "@/app/[locale]/(routes)/invoices/components/invoices-table";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const invoice = {
  id: "i1", number: "1", type: "INVOICE", status: "ISSUED", issueDate: "2026-03-05T00:00:00.000Z", dueDate: "2026-03-19T23:30:00.000Z",
  grandTotal: "10", currency: "CZK", account: null, series: null,
};

it("shows the stored day whatever the time zone of the server or the browser", () => {
  const format = jest.spyOn(Date.prototype, "toLocaleDateString");
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale="cs" timeZone="UTC" messages={{}}><InvoicesTable invoices={[invoice]} /></NextIntlClientProvider>,
  );
  expect(html).toContain("5. 3. 2026");
  expect(html).toContain("19. 3. 2026");
  expect(format.mock.calls.map(([, options]) => options?.timeZone)).toEqual(["UTC", "UTC"]);
});
