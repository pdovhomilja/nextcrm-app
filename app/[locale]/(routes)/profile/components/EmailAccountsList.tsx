"use client";

import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Info } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import {
  createEmailAccount,
  deleteEmailAccount,
  setEmailAccountActive,
  testEmailConnection,
  listImapFolders,
} from "@/actions/emails/accounts";
import type { getEmailAccounts } from "@/actions/emails/accounts";
import { triggerSync } from "@/actions/emails/sync";
import { dateFnsLocale } from "@/i18n/date-fns-locale";
import { listErrorText } from "@/lib/list-action-error";

const GMAIL_LABEL = "Gmail";
const APP_PASSWORD_SAMPLE = "xxxx xxxx xxxx xxxx";

type Account = Awaited<ReturnType<typeof getEmailAccounts>>[number];

export function EmailAccountsList({ accounts }: { accounts: Account[] }) {
  const t = useTranslations("ProfilePage.emailAccounts");
  const tTable = useTranslations("DataTable");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [form, setForm] = useState({
    label: "",
    imapHost: "",
    imapPort: "993",
    imapSsl: true,
    smtpHost: "",
    smtpPort: "465",
    smtpSsl: true,
    allowSelfSignedTls: false,
    username: "",
    password: "",
    sentFolderName: "Sent",
  });

  const [provider, setProvider] = useState<"gmail" | "generic">("generic");
  const [discovering, setDiscovering] = useState(false);
  const [folders, setFolders] = useState<string[]>([]);
  const [discoverError, setDiscoverError] = useState<string | null>(null);

  const refresh = () => router.refresh();

  function applyGmailPreset() {
    setProvider("gmail");
    setForm((f) => ({
      ...f,
      label: f.label || GMAIL_LABEL,
      imapHost: "imap.gmail.com",
      imapPort: "993",
      imapSsl: true,
      smtpHost: "smtp.gmail.com",
      smtpPort: "465",
      smtpSsl: true,
      sentFolderName: "[Gmail]/Sent Mail",
    }));
  }

  async function handleDiscover() {
    setDiscovering(true);
    setDiscoverError(null);
    setFolders([]);
    const result = await listImapFolders({
      imapHost: form.imapHost,
      imapPort: Number(form.imapPort),
      imapSsl: form.imapSsl,
      allowSelfSignedTls: form.allowSelfSignedTls,
      username: form.username,
      password: form.password,
    });
    setDiscovering(false);
    if (!result.ok) {
      setDiscoverError(listErrorText(tTable, result.error));
      return;
    }
    setFolders(result.folders);
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    const result = await testEmailConnection({
      imapHost: form.imapHost,
      imapPort: Number(form.imapPort),
      imapSsl: form.imapSsl,
      allowSelfSignedTls: form.allowSelfSignedTls,
      username: form.username,
      password: form.password,
    });
    setTesting(false);
    setTestResult(result.ok ? `✓ ${t("dialog.testOk")}` : `✗ ${listErrorText(tTable, result.error!)}`);
  }

  async function handleCreate() {
    setTestResult(null);
    try {
      await createEmailAccount({
        ...form,
        imapPort: Number(form.imapPort),
        smtpPort: Number(form.smtpPort),
      });
    } catch {
      // The server's reason can name the host; the form already shows what was entered.
      setTestResult(`✗ ${t("dialog.saveFailed")}`);
      return;
    }
    setOpen(false);
    refresh();
  }

  async function handleDelete(id: string) {
    if (!confirm(t("deleteConfirm"))) return;
    await deleteEmailAccount(id);
    refresh();
  }

  async function handleToggle(id: string, current: boolean) {
    await setEmailAccountActive(id, !current);
    refresh();
  }

  async function handleSync(id: string) {
    setSyncingId(id);
    try {
      await triggerSync(id);
      refresh();
    } finally {
      setSyncingId(null);
    }
  }

  return (
    <div className="space-y-3">
      {accounts.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      )}
      {accounts.map((acc) => (
        <div
          key={acc.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-4 py-3"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-medium">{acc.label}</p>
            <p className="text-xs text-muted-foreground">
              <bdi>{acc.username} @ {acc.imapHost}</bdi>
            </p>
            {acc.lastSyncedAt && (
              <p className="text-xs text-muted-foreground">
                {t("lastSynced", {
                  date: formatDistanceToNow(new Date(acc.lastSyncedAt), {
                    addSuffix: true,
                    locale: dateFnsLocale(locale),
                  }),
                })}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={acc.isActive ? "default" : "secondary"}
              className="cursor-pointer"
              onClick={() => handleToggle(acc.id, acc.isActive)}
            >
              {t(acc.isActive ? "active" : "inactive")}
            </Badge>
            <Button
              variant="ghost"
              size="sm"
              disabled={syncingId === acc.id}
              onClick={() => handleSync(acc.id)}
            >
              <RefreshCw className="me-1 h-3 w-3" />
              {t(syncingId === acc.id ? "syncing" : "sync")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => handleDelete(acc.id)}
            >
              {t("delete")}
            </Button>
          </div>
        </div>
      ))}

      <Dialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) {
            setProvider("generic");
            setFolders([]);
            setDiscoverError(null);
          }
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            {t("add")}
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t(provider === "gmail" ? "dialog.gmailTitle" : "dialog.imapTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {/* Provider quick-select */}
            <div className="flex gap-2 pb-1">
              <Button
                type="button"
                variant={provider === "gmail" ? "default" : "outline"}
                size="sm"
                className="gap-1.5"
                onClick={applyGmailPreset}
              >
                <svg width="14" height="14" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.2 0 5.9 1.1 8.1 2.9l6-6C34.5 3.1 29.6 1 24 1 14.8 1 7 6.7 3.7 14.7l7 5.4C12.4 14 17.7 9.5 24 9.5z"/>
                  <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h12.4c-.5 2.8-2.1 5.2-4.5 6.8l7 5.4C42.9 37.1 46.1 31.3 46.1 24.5z"/>
                  <path fill="#FBBC05" d="M10.7 28.5A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.1.7-4.5l-7-5.4A23.5 23.5 0 0 0 .5 24c0 3.8.9 7.3 2.7 10.4l7-5.9z"/>
                  <path fill="#34A853" d="M24 46.5c5.6 0 10.3-1.8 13.7-5l-7-5.4c-1.9 1.2-4.2 2-6.7 2-6.3 0-11.6-4.5-13.3-10.5l-7 5.4C7 41.8 14.8 46.5 24 46.5z"/>
                </svg>
                {t("dialog.gmail")}
              </Button>
              <Button
                type="button"
                variant={provider === "generic" ? "default" : "outline"}
                size="sm"
                onClick={() => {
                  setProvider("generic");
                  setFolders([]);
                  setDiscoverError(null);
                  setForm((f) => ({
                    ...f,
                    label: f.label === GMAIL_LABEL ? "" : f.label,
                    imapHost: f.imapHost === "imap.gmail.com" ? "" : f.imapHost,
                    smtpHost: f.smtpHost === "smtp.gmail.com" ? "" : f.smtpHost,
                    sentFolderName: f.sentFolderName === "[Gmail]/Sent Mail" ? "Sent" : f.sentFolderName,
                  }));
                }}
              >
                {t("dialog.other")}
              </Button>
            </div>

            {/* All fields except sentFolderName and password */}
            {(
              [
                { key: "label", type: "text" },
                { key: "imapHost", type: "text" },
                { key: "imapPort", type: "number" },
                { key: "smtpHost", type: "text" },
                { key: "smtpPort", type: "number" },
                { key: "username", type: "email" },
              ] as const
            ).map(({ key, type }) => (
              <div key={key} className="space-y-1">
                <Label htmlFor={key}>{t(`dialog.${key}`)}</Label>
                <Input
                  id={key}
                  type={type}
                  value={form[key] as string}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                />
              </div>
            ))}

            {/* App Password hint for Gmail */}
            {provider === "gmail" && (
              <Alert className="border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-100">
                <Info className="h-4 w-4 shrink-0" />
                <AlertDescription className="text-xs leading-relaxed">
                  {t.rich("dialog.gmailHint", {
                    b: (chunks) => <strong>{chunks}</strong>,
                    a: (chunks) => (
                      <a
                        href="https://myaccount.google.com/apppasswords"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium underline underline-offset-2"
                      >
                        {chunks}
                      </a>
                    ),
                  })}
                </AlertDescription>
              </Alert>
            )}

            {/* Password field */}
            <div className="space-y-1">
              <Label htmlFor="password">
                {t(provider === "gmail" ? "dialog.appPassword" : "dialog.password")}
              </Label>
              <Input
                id="password"
                type="password"
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                placeholder={provider === "gmail" ? APP_PASSWORD_SAMPLE : ""}
              />
            </div>

            {/* Sent Folder Name with Discover */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label htmlFor="sentFolderName">{t("dialog.sentFolder")}</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  disabled={discovering || !form.imapHost || !form.username || !form.password}
                  onClick={handleDiscover}
                >
                  {t(discovering ? "dialog.discovering" : "dialog.discover")}
                </Button>
              </div>
              {folders.length > 0 ? (
                <select
                  id="sentFolderName"
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={form.sentFolderName}
                  onChange={(e) => setForm((f) => ({ ...f, sentFolderName: e.target.value }))}
                >
                  {folders.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              ) : (
                <Input
                  id="sentFolderName"
                  type="text"
                  value={form.sentFolderName}
                  onChange={(e) => setForm((f) => ({ ...f, sentFolderName: e.target.value }))}
                  placeholder={t("dialog.sentFolderPlaceholder")}
                />
              )}
              {discoverError && (
                <p className="text-xs text-destructive">{discoverError}</p>
              )}
            </div>

            {/* SSL toggles */}
            <div className="flex items-center gap-2">
              <Switch
                id="imapSsl"
                checked={form.imapSsl}
                onCheckedChange={(v) => setForm((f) => ({ ...f, imapSsl: v }))}
              />
              <Label htmlFor="imapSsl">{t("dialog.imapSsl")}</Label>
              <Switch
                id="smtpSsl"
                checked={form.smtpSsl}
                onCheckedChange={(v) => setForm((f) => ({ ...f, smtpSsl: v }))}
                className="ms-4"
              />
              <Label htmlFor="smtpSsl">{t("dialog.smtpSsl")}</Label>
            </div>

            {/* Self-signed TLS opt-out */}
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Switch
                  id="allowSelfSignedTls"
                  checked={form.allowSelfSignedTls}
                  onCheckedChange={(v) => setForm((f) => ({ ...f, allowSelfSignedTls: v }))}
                />
                <Label htmlFor="allowSelfSignedTls">
                  {t("dialog.selfSigned")}
                </Label>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("dialog.selfSignedHint")}
              </p>
            </div>

            {testResult && (
              <p
                className={`text-sm ${testResult.startsWith("✓") ? "text-green-600" : "text-destructive"}`}
              >
                {testResult}
              </p>
            )}
            <div className="flex gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={handleTest} disabled={testing}>
                {t(testing ? "dialog.testing" : "dialog.test")}
              </Button>
              <Button size="sm" onClick={handleCreate}>
                {t("dialog.save")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
