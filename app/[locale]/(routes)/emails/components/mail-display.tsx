"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { format } from "date-fns";

import { Forward, Reply, Trash2 } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { dateFnsLocale } from "@/i18n/date-fns-locale";
import type { Mail } from "@/app/[locale]/(routes)/emails/data";
import { getEmail, deleteEmail } from "@/actions/emails/messages";
import { ComposeModal } from "@/app/[locale]/(routes)/emails/components/ComposeModal";

interface MailDisplayProps {
  mail: Mail | null;
  activeAccountId: string | null;
}

export function MailDisplay({ mail, activeAccountId }: MailDisplayProps) {
  const t = useTranslations("EmailsPage.message");
  const tMail = useTranslations("EmailsPage");
  const locale = useLocale();
  const router = useRouter();

  const [fetchedEmail, setFullEmail] = useState<Awaited<ReturnType<typeof getEmail>> | null>(null);
  const fullEmail = mail?.id ? fetchedEmail : null;

  useEffect(() => {
    if (!mail?.id) return;
    let cancelled = false;
    getEmail(mail.id)
      .then((data) => { if (!cancelled) setFullEmail(data); })
      .catch(() => { if (!cancelled) setFullEmail(null); });
    return () => { cancelled = true; };
  }, [mail?.id]);

  const senderName = fullEmail?.fromName ?? fullEmail?.fromEmail ?? "?";
  const senderInitials = senderName
    .split(" ")
    .map((c) => c[0])
    .join("")
    .toUpperCase();

  async function handleDelete() {
    if (!mail?.id) return;
    try {
      await deleteEmail(mail.id);
      router.refresh();
    } catch (e) {
      console.error("Failed to delete email", e);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center p-2">
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                disabled={!mail}
                onClick={handleDelete}
              >
                <Trash2 className="h-4 w-4" />
                <span className="sr-only">{t("trash")}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("trash")}</TooltipContent>
          </Tooltip>
        </div>
        <div className="ms-auto flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <ComposeModal
                accountId={activeAccountId ?? ""}
                mode="reply"
                replyTo={fullEmail ? (fullEmail as unknown as Mail) : undefined}
                trigger={
                  <Button variant="ghost" size="icon" disabled={!fullEmail}>
                    <Reply className="h-4 w-4 rtl:-scale-x-100" />
                    <span className="sr-only">{t("reply")}</span>
                  </Button>
                }
              />
            </TooltipTrigger>
            <TooltipContent>{t("reply")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ComposeModal
                accountId={activeAccountId ?? ""}
                mode="forward"
                replyTo={fullEmail ? (fullEmail as unknown as Mail) : undefined}
                trigger={
                  <Button variant="ghost" size="icon" disabled={!fullEmail}>
                    <Forward className="h-4 w-4 rtl:-scale-x-100" />
                    <span className="sr-only">{t("forward")}</span>
                  </Button>
                }
              />
            </TooltipTrigger>
            <TooltipContent>{t("forward")}</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <Separator />
      {mail ? (
        <div className="flex flex-1 flex-col">
          <div className="flex items-start p-4">
            <div className="flex items-start gap-4 text-sm">
              <Avatar>
                <AvatarImage alt={senderName} />
                <AvatarFallback>{senderInitials}</AvatarFallback>
              </Avatar>
              <div className="grid gap-1">
                <div className="font-semibold">
                  {fullEmail?.fromName ?? fullEmail?.fromEmail ?? t("unknown")}
                </div>
                <div className="line-clamp-1 text-xs">
                  {fullEmail?.subject ?? tMail("noSubject")}
                </div>
                <div className="line-clamp-1 text-xs">
                  <span className="font-medium">{t("from")}</span>{" "}
                  {fullEmail?.fromEmail ?? ""}
                </div>
                {Array.isArray(fullEmail?.toRecipients) && fullEmail.toRecipients.length > 0 && (
                  <div className="line-clamp-1 text-xs">
                    <span className="font-medium">{t("to")}</span>{" "}
                    {(fullEmail.toRecipients as { name?: string; email: string }[])
                      .map((r) => r.name ?? r.email).join(", ")}
                  </div>
                )}
                {Array.isArray(fullEmail?.ccRecipients) && fullEmail.ccRecipients.length > 0 && (
                  <div className="line-clamp-1 text-xs">
                    <span className="font-medium">{t("cc")}</span>{" "}
                    {(fullEmail.ccRecipients as { name?: string; email: string }[])
                      .map((r) => r.name ?? r.email).join(", ")}
                  </div>
                )}
              </div>
            </div>
            {fullEmail?.sentAt && (
              <div className="ms-auto text-xs text-muted-foreground">
                {format(new Date(fullEmail.sentAt), "PPpp", { locale: dateFnsLocale(locale) })}
              </div>
            )}
          </div>
          <Separator />
          <div className="flex-1 overflow-auto">
            {fullEmail?.bodyHtml ? (
              <iframe
                srcDoc={fullEmail.bodyHtml}
                sandbox="allow-popups allow-popups-to-escape-sandbox"
                referrerPolicy="no-referrer"
                className="w-full border-0"
                style={{ height: "600px", maxHeight: "600px" }}
                title={t("body")}
              />
            ) : (
              <pre className="whitespace-pre-wrap p-4 text-sm font-sans">
                {fullEmail?.bodyText ?? t(fullEmail ? "noContent" : "loading")}
              </pre>
            )}
          </div>
        </div>
      ) : (
        <div className="p-8 text-center text-muted-foreground">
          {t("none")}
        </div>
      )}
    </div>
  );
}
