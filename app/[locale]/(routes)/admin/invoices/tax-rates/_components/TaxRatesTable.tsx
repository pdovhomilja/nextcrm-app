"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Pencil, Trash2 } from "lucide-react";
import { useVatCategoryName, VatTreatmentFields } from "@/app/[locale]/(routes)/invoices/components/vat-treatment";
import { VATEX_CODE, type VatTreatment } from "@/lib/invoices/einvoice";

interface TaxRate extends VatTreatment {
  id: string;
  name: string;
  rate: string;
  isDefault: boolean;
  active: boolean;
}

const NO_TREATMENT = { vatCategory: "", exemptionReason: "", vatexCode: "" };

interface TaxRatesTableProps {
  rates: TaxRate[];
}

export function TaxRatesTable({ rates }: TaxRatesTableProps) {
  const t = useTranslations("InvoicesAdminPage.taxRates");
  const tInvoices = useTranslations("InvoicesAdminPage.table");
  const tCommon = useTranslations("Common");
  const tEInvoice = useTranslations("EInvoice");
  const categoryName = useVatCategoryName();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [rate, setRate] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [active, setActive] = useState(true);
  const [treatment, setTreatment] = useState(NO_TREATMENT);

  const resetForm = () => {
    setEditId(null);
    setName("");
    setRate("");
    setIsDefault(false);
    setActive(true);
    setTreatment(NO_TREATMENT);
  };

  const openEdit = (r: TaxRate) => {
    setEditId(r.id);
    setName(r.name);
    setRate(r.rate);
    setIsDefault(r.isDefault);
    setActive(r.active);
    setTreatment({
      vatCategory: r.vatCategory ?? "",
      exemptionReason: r.exemptionReason ?? "",
      vatexCode: r.vatexCode ?? "",
    });
    setOpen(true);
  };

  const handleSave = async () => {
    if (treatment.vatexCode && !VATEX_CODE.test(treatment.vatexCode)) {
      toast.error(tEInvoice("vatexInvalid"));
      return;
    }
    const body = {
      name,
      rate: parseFloat(rate),
      isDefault,
      active,
      vatCategory: treatment.vatCategory || null,
      exemptionReason: treatment.exemptionReason.trim() || null,
      vatexCode: treatment.vatexCode || null,
    };
    try {
      const url = editId
        ? `/api/admin/invoices/tax-rates/${editId}`
        : "/api/admin/invoices/tax-rates";
      const method = editId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await res.text());
      toast.success(editId ? t("updated") : t("created"));
      setOpen(false);
      resetForm();
      router.refresh();
    } catch {
      toast.error(t("saveFailed"));
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm(t("deleteConfirm"))) return;
    try {
      const res = await fetch(`/api/admin/invoices/tax-rates/${id}`, {
        method: "DELETE",
      });
      if (res.status === 409) {
        toast.error(t("taxRateInUse"));
        return;
      }
      if (!res.ok) throw new Error(await res.text());
      toast.success(t("deleted"));
      router.refresh();
    } catch {
      toast.error(t("deleteFailed"));
    }
  };

  return (
    <div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("name")}</TableHead>
            <TableHead>{t("rate")}</TableHead>
            <TableHead>{tEInvoice("vatCategory")}</TableHead>
            <TableHead>{t("isDefault")}</TableHead>
            <TableHead>{t("active")}</TableHead>
            <TableHead className="w-20">{tInvoices("actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rates.map((r) => (
            <TableRow key={r.id} className={!r.active ? "opacity-50" : ""}>
              <TableCell className="font-medium">{r.name}</TableCell>
              <TableCell>{r.rate}%</TableCell>
              <TableCell>{r.vatCategory ? categoryName(r.vatCategory) : "-"}</TableCell>
              <TableCell>{r.isDefault ? tInvoices("yes") : tInvoices("no")}</TableCell>
              <TableCell>{r.active ? t("active") : tInvoices("inactive")}</TableCell>
              <TableCell>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => openEdit(r)}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDelete(r.id)}
                    disabled={r.isDefault}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
          {rates.length === 0 && (
            <TableRow>
              <TableCell colSpan={6} className="text-center text-muted-foreground">
                {t("empty")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      <Dialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) resetForm();
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline" size="sm" className="mt-4">
            + {t("add")}
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editId ? t("edit") : t("add")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{t("name")}</Label>
              <Input
                placeholder={t("namePlaceholder")}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>{t("rate")}</Label>
              <Input
                type="number"
                step="0.01"
                placeholder={t("ratePlaceholder")}
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
            </div>
            <VatTreatmentFields
              value={treatment}
              onChange={(change) => setTreatment({ ...treatment, ...change })}
              emptyLabel={tEInvoice("noCategory")}
            />
            <div className="flex items-center gap-2">
              <Switch checked={isDefault} onCheckedChange={setIsDefault} />
              <Label>{t("isDefault")}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch checked={active} onCheckedChange={setActive} />
              <Label>{t("active")}</Label>
            </div>
            <Button
              onClick={handleSave}
              disabled={!name || !rate}
            >
              {editId ? tCommon("update") : tCommon("create")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
