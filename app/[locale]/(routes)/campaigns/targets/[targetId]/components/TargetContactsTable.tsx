"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslations } from "next-intl";
import { leftBehindBefore } from "@/lib/enrichment/runs";
import { responseErrorText } from "@/lib/list-action-error";

interface TargetContact {
  id: string;
  name: string | null;
  email: string | null;
  title: string | null;
  phone: string | null;
  linkedinUrl: string | null;
  source: string;
  enrichStatus: string;
  updatedAt: Date | string;
}

interface Props {
  targetId: string;
  contacts: TargetContact[];
}

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  COMPLETED: "default",
  RUNNING:   "secondary",
  PENDING:   "outline",
  FAILED:    "destructive",
  SKIPPED:   "outline",
};

const canEnrich = ({ enrichStatus, updatedAt }: TargetContact) =>
  enrichStatus === "PENDING" || enrichStatus === "FAILED" || (enrichStatus === "RUNNING" && new Date(updatedAt) < leftBehindBefore());

export function TargetContactsTable({ targetId, contacts: initialContacts }: Props) {
  const t = useTranslations("Enrichment");
  const tTable = useTranslations("DataTable");
  const tCrm = useTranslations("CrmPage");
  const [contacts, setContacts] = useState(initialContacts);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", linkedinUrl: "" });
  const [saving, setSaving] = useState(false);

  async function handleAddContact(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/crm/targets/${targetId}/contacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        toast.error(await responseErrorText(tTable, res, t("targetContacts.addFailed")));
        return;
      }
      const created: TargetContact = await res.json();
      setContacts((prev) => [...prev, created]);
      setOpen(false);
      setForm({ name: "", email: "", phone: "", linkedinUrl: "" });
      toast.success(t("targetContacts.added"));
    } catch {
      toast.error(t("targetContacts.addFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function handleEnrichContact(contactId: string) {
    try {
      const res = await fetch(`/api/crm/targets/${targetId}/contacts/${contactId}/enrich`, {
        method: "POST",
      });
      if (!res.ok) throw new Error(await res.text());
      setContacts((prev) =>
        prev.map((c) => c.id === contactId ? { ...c, enrichStatus: "RUNNING", updatedAt: new Date() } : c)
      );
      toast.success(t("started"));
    } catch {
      toast.error(t("startFailed"));
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{tCrm("contacts.viewTitle")}</h3>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">{t("targetContacts.add")}</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("targetContacts.add")}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleAddContact} className="space-y-4">
              <div className="space-y-1">
                <Label htmlFor="name">{tTable("columns.personName")}</Label>
                <Input
                  id="name"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder={t("targetContacts.namePlaceholder")}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="email">{t("field.email")}</Label>
                <Input
                  id="email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="jane@acme.com"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="phone">{tTable("columns.phone")}</Label>
                <Input
                  id="phone"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  placeholder="+1 415 000 0000"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="linkedinUrl">{t("field.social_linkedin")}</Label>
                <Input
                  id="linkedinUrl"
                  value={form.linkedinUrl}
                  onChange={(e) => setForm((f) => ({ ...f, linkedinUrl: e.target.value }))}
                  placeholder="https://linkedin.com/in/..."
                />
              </div>
              <Button type="submit" disabled={saving} className="w-full">
                {saving ? t("targetContacts.adding") : t("targetContacts.add")}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {contacts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("targetContacts.empty")}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tTable("columns.personName")}</TableHead>
              <TableHead>{t("targetContacts.jobTitle")}</TableHead>
              <TableHead>{t("field.email")}</TableHead>
              <TableHead>{tTable("columns.phone")}</TableHead>
              <TableHead>{t("targetContacts.linkedin")}</TableHead>
              <TableHead>{tTable("columns.status")}</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {contacts.map((contact) => {
              const status = contact.enrichStatus in STATUS_VARIANT ? contact.enrichStatus : "PENDING";
              return (
                <TableRow key={contact.id}>
                  <TableCell className="font-medium">{contact.name ?? "—"}</TableCell>
                  <TableCell>{contact.title ?? "—"}</TableCell>
                  <TableCell>{contact.email ?? "—"}</TableCell>
                  <TableCell><bdi>{contact.phone ?? "—"}</bdi></TableCell>
                  <TableCell>
                    {contact.linkedinUrl ? (
                      <a
                        href={contact.linkedinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-blue-600 hover:underline"
                      >
                        {tTable("actions.view")}
                      </a>
                    ) : "—"}
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[status]}>
                      {status === "COMPLETED" ? t("targetContacts.enriched") : t(`status.${status}`)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {canEnrich(contact) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEnrichContact(contact.id)}
                      >
                        {t("enrich")}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
