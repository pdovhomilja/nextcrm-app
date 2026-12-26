"use client";

import { useTranslations } from "next-intl";
import type { EInvoiceProblem } from "@/lib/invoices/ubl";
import { useVatCategoryName } from "./vat-treatment";

/** Problems that sit on the issued invoice, where nobody can change them any more. */
const isOnInvoice = ({ code }: EInvoiceProblem) => /^(BUYER|LINE|MIXED)_/.test(code);

export function EInvoiceProblems({ problems }: { problems: EInvoiceProblem[] }) {
  const t = useTranslations("EInvoice.problems");
  const categoryName = useVatCategoryName();
  return (
    <ul className="list-disc space-y-1 ps-5 text-sm">
      {problems.map((problem, index) => (
        <li key={index}>
          {t(problem.code, {
            line: "line" in problem ? problem.line : "",
            item: "item" in problem ? problem.item : "",
            category: "category" in problem ? categoryName(problem.category) : "",
          })}
        </li>
      ))}
    </ul>
  );
}

/** What can still be done about them. */
export function IssuedInvoiceHint({ problems }: { problems: EInvoiceProblem[] }) {
  const t = useTranslations("EInvoice");
  return problems.some(isOnInvoice) ? <p className="text-sm text-muted-foreground">{t("issuedHint")}</p> : null;
}
