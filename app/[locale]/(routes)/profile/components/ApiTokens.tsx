"use client";
import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { createApiToken, getApiTokens, deleteApiToken } from "@/actions/api-tokens";
import { listErrorText } from "@/lib/list-action-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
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
  DialogDescription,
} from "@/components/ui/dialog";

const TOKEN_PREFIX = "nxtc__";

type TokenRow = {
  id: string;
  name: string;
  tokenPrefix: string;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
};

export function ApiTokens() {
  const t = useTranslations("ProfilePage.apiTokens");
  const tTable = useTranslations("DataTable");
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [name, setName] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function load() {
    const res = await getApiTokens();
    if (res.data) setTokens(res.data as TokenRow[]);
  }

  useEffect(() => {
    let cancelled = false;
    getApiTokens().then((res) => {
      if (!cancelled && res.data) setTokens(res.data as TokenRow[]);
    });
    return () => { cancelled = true; };
  }, []);

  async function handleCreate() {
    if (!name.trim()) return;
    setLoading(true);
    setError(null);
    const res = await createApiToken({
      name: name.trim(),
      expiresAt: expiresAt ? new Date(expiresAt) : undefined,
    });
    setLoading(false);
    if (res.error) { setError(listErrorText(tTable, res.error)); return; }
    setNewToken(res.data!.rawToken);
    setName("");
    setExpiresAt("");
    await load();
  }

  async function handleRevoke(tokenId: string) {
    if (!confirm(t("revokeConfirm"))) return;
    await deleteApiToken(tokenId);
    await load();
  }

  function handleCopy() {
    if (!newToken) return;
    navigator.clipboard.writeText(newToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const active = tokens.filter(
    (token) => !token.revokedAt && (!token.expiresAt || new Date(token.expiresAt) > new Date())
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>
          {t.rich("description", { code: (chunks) => <code>{chunks}</code> })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Generate form */}
        <div className="flex gap-2">
          <Input
            placeholder={t("namePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="max-w-xs"
          />
          <Input
            type="date"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            className="max-w-[160px]"
            title={t("expiryTitle")}
          />
          <Button onClick={handleCreate} disabled={loading || !name.trim()}>
            {t(loading ? "generating" : "generate")}
          </Button>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}

        {/* Token list */}
        {active.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("name")}</TableHead>
                <TableHead>{t("prefix")}</TableHead>
                <TableHead>{t("created")}</TableHead>
                <TableHead>{t("expires")}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {active.map((token) => (
                <TableRow key={token.id}>
                  <TableCell>{token.name}</TableCell>
                  <TableCell className="font-mono text-sm">
                    <bdi>{TOKEN_PREFIX}{token.tokenPrefix}…</bdi>
                  </TableCell>
                  <TableCell>{formatInAppTimeZone(token.createdAt, "YYYY-MM-DD")}</TableCell>
                  <TableCell>
                    {token.expiresAt ? formatInAppTimeZone(token.expiresAt, "YYYY-MM-DD") : t("never")}
                  </TableCell>
                  <TableCell>
                    <Button variant="destructive" size="sm" onClick={() => handleRevoke(token.id)}>
                      {t("revoke")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {/* New token reveal modal */}
        <Dialog open={!!newToken} onOpenChange={() => setNewToken(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("createdTitle")}</DialogTitle>
              <DialogDescription>
                {t("createdDescription")}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <code className="block break-all rounded bg-muted p-3 text-sm">
                {newToken}
              </code>
              <Button onClick={handleCopy} className="w-full">
                {t(copied ? "copied" : "copy")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
