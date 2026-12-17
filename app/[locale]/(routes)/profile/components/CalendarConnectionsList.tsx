"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { isolate } from "@/i18n/isolate";
import { formatInAppTimeZone } from "@/i18n/time-zone";

type Connection = {
  id: string;
  provider: string;
  accountEmail: string;
  scopeLevel: string;
  isActive: boolean;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
};

// Outcome of the Google OAuth callback, passed back as ?calendar=<result>.
const CALLBACK_MESSAGES: Record<
  string,
  { tone: "success" | "error"; key: "connected" | "callbackError" | "stateMismatch" | "noRefreshToken" }
> = {
  connected: { tone: "success", key: "connected" },
  error: { tone: "error", key: "callbackError" },
  "state-mismatch": { tone: "error", key: "stateMismatch" },
  "no-refresh-token": { tone: "error", key: "noRefreshToken" },
};

export function CalendarConnectionsList() {
  const t = useTranslations("ProfilePage.calendar");
  const tCommon = useTranslations("Common");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const callbackResult = searchParams.get("calendar");
  const banner = callbackResult ? CALLBACK_MESSAGES[callbackResult] ?? null : null;

  const [connections, setConnections] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/profile/calendar-connections");
      if (!res.ok) throw new Error(String(res.status));
      setConnections((await res.json()).connections);
      setError(null);
    } catch (e) {
      setError(t("loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (callbackResult) {
      const msg = CALLBACK_MESSAGES[callbackResult];
      if (msg) {
        if (msg.tone === "success") {
          toast.success(t(msg.key));
        } else {
          toast.error(t(msg.key));
        }
      }

      // Remove query param 'calendar' from URL while preserving other params like 'tab=calendar'
      const params = new URLSearchParams(searchParams.toString());
      params.delete("calendar");
      const query = params.toString() ? `?${params.toString()}` : "";
      router.replace(`${pathname}${query}`, { scroll: false });
    }
  }, [callbackResult, pathname, router, searchParams, t]);

  async function disconnect(id: string) {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/profile/calendar-connections/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(String(res.status));
      toast.success(t("disconnected"));
      await load();
    } catch {
      const errorMsg = t("disconnectFailed");
      toast.error(errorMsg);
      setError(errorMsg);
    } finally {
      setDeletingId(null);
    }
  }

  // The OAuth callback writes the granted scope level verbatim, because the
  // stored level must always describe the stored refresh token (a row claiming
  // "readwrite" while holding a readonly token deactivates the whole
  // connection on the first outbound 403). That makes it this button's job not
  // to request LESS than the rep already has: clicking plain "Connect" to
  // re-auth an account with two-way sync enabled must not come back with a
  // readonly grant. Any existing readwrite connection therefore promotes the
  // request to readwrite — matching is by account email server-side, and
  // asking for write scope on a genuinely new second account is at worst a
  // wider consent screen for a rep who has already opted into two-way sync.
  const connectLevel = connections.some((c) => c.scopeLevel === "readwrite")
    ? "readwrite"
    : "readonly";

  return (
    <div className="space-y-3 rounded-lg border p-4">
      {banner && (
        <p
          className={
            banner.tone === "success"
              ? "rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-600 dark:text-emerald-400"
              : "rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          }
        >
          {t(banner.key)}
        </p>
      )}
      <div className="flex items-center justify-between">
        <h3 className="font-medium">{t("title")}</h3>
        <Button asChild size="sm">
          <a href={`/api/profile/calendar-connections/google/authorize?level=${connectLevel}`}>
            {t("connectGoogle")}
          </a>
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {loading ? (
        <p className="text-sm text-muted-foreground">{tCommon("loading")}</p>
      ) : connections.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="space-y-2">
          {connections.map((c) => (
            <li key={c.id} className="flex items-center justify-between rounded border p-2">
              <div>
                <p className="text-sm font-medium">{c.accountEmail}</p>
                <p className="text-xs text-muted-foreground">
                  {c.scopeLevel === "readwrite" ? t("twoWay") : t("inboundOnly")}{" · "}
                  {c.isActive
                    ? c.lastSyncedAt
                      ? (() => {
                          const date = formatInAppTimeZone(c.lastSyncedAt, "YYYY-MM-DD HH:mm");
                          return isolate(t("synced", { date }), date);
                        })()
                      : t("waitingSync")
                    : c.lastSyncError
                      ? isolate(t("needsReconnectWithError", { error: c.lastSyncError }), c.lastSyncError)
                      : t("needsReconnect")}
                </p>
              </div>
              <div className="flex gap-2">
                {c.isActive && c.scopeLevel !== "readwrite" && (
                  <Button asChild size="sm" variant="secondary">
                    {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- API route that redirects to Google OAuth; needs a full page navigation */}
                    <a href="/api/profile/calendar-connections/google/authorize?level=readwrite">
                      {t("enableTwoWay")}
                    </a>
                  </Button>
                )}
                {!c.isActive && (
                  <Button asChild size="sm" variant="secondary">
                    <a href={`/api/profile/calendar-connections/google/authorize?level=${c.scopeLevel === "readwrite" ? "readwrite" : "readonly"}`}>
                      {t("reconnect")}
                    </a>
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => disconnect(c.id)}
                  disabled={deletingId !== null}
                >
                  {deletingId === c.id ? t("disconnecting") : t("disconnect")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
