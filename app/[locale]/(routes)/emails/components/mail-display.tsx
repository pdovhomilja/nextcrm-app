"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { addDays, nextSaturday } from "date-fns";
import { format, addHours } from "date-fns";

import {
  Archive,
  ArchiveX,
  Clock,
  Forward,
  MoreVertical,
  Reply,
  ReplyAll,
  Trash2,
} from "lucide-react";

import {
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  DropdownMenu,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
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
  const today = new Date();
  const snoozeTime = (date: Date) => date.toLocaleString(locale, { weekday: "short", hour: "numeric", minute: "2-digit" });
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
              <Button variant="ghost" size="icon" disabled={!mail}>
                <Archive className="h-4 w-4" />
                <span className="sr-only">{t("archive")}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("archive")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" disabled={!mail}>
                <ArchiveX className="h-4 w-4" />
                <span className="sr-only">{t("junk")}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("junk")}</TooltipContent>
          </Tooltip>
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
          <Separator orientation="vertical" className="mx-1 h-6" />
          <Tooltip>
            <Popover>
              <PopoverTrigger asChild>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" disabled={!mail}>
                    <Clock className="h-4 w-4" />
                    <span className="sr-only">{t("snooze")}</span>
                  </Button>
                </TooltipTrigger>
              </PopoverTrigger>
              <PopoverContent className="flex w-[535px] p-0">
                <div className="flex flex-col gap-2 border-e px-2 py-4">
                  <div className="px-4 text-sm font-medium">{t("snoozeUntil")}</div>
                  <div className="grid min-w-[250px] gap-1">
                    <Button
                      variant="ghost"
                      className="justify-start font-normal"
                    >
                      {t("laterToday")}{" "}
                      <span className="ms-auto text-muted-foreground">
                        {snoozeTime(addHours(today, 4))}
                      </span>
                    </Button>
                    <Button
                      variant="ghost"
                      className="justify-start font-normal"
                    >
                      {t("tomorrow")}
                      <span className="ms-auto text-muted-foreground">
                        {snoozeTime(addDays(today, 1))}
                      </span>
                    </Button>
                    <Button
                      variant="ghost"
                      className="justify-start font-normal"
                    >
                      {t("thisWeekend")}
                      <span className="ms-auto text-muted-foreground">
                        {snoozeTime(nextSaturday(today))}
                      </span>
                    </Button>
                    <Button
                      variant="ghost"
                      className="justify-start font-normal"
                    >
                      {t("nextWeek")}
                      <span className="ms-auto text-muted-foreground">
                        {snoozeTime(addDays(today, 7))}
                      </span>
                    </Button>
                  </div>
                </div>
                <div className="p-2">
                  <Calendar />
                </div>
              </PopoverContent>
            </Popover>
            <TooltipContent>{t("snooze")}</TooltipContent>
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
                  <Button variant="ghost" size="icon" disabled={!mail}>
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
              <Button variant="ghost" size="icon" disabled={!mail}>
                <ReplyAll className="h-4 w-4 rtl:-scale-x-100" />
                <span className="sr-only">{t("replyAll")}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("replyAll")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ComposeModal
                accountId={activeAccountId ?? ""}
                mode="forward"
                replyTo={fullEmail ? (fullEmail as unknown as Mail) : undefined}
                trigger={
                  <Button variant="ghost" size="icon" disabled={!mail}>
                    <Forward className="h-4 w-4 rtl:-scale-x-100" />
                    <span className="sr-only">{t("forward")}</span>
                  </Button>
                }
              />
            </TooltipTrigger>
            <TooltipContent>{t("forward")}</TooltipContent>
          </Tooltip>
        </div>
        <Separator orientation="vertical" className="mx-2 h-6" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" disabled={!mail}>
              <MoreVertical className="h-4 w-4" />
              <span className="sr-only">{t("more")}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem>{t("markUnread")}</DropdownMenuItem>
            <DropdownMenuItem>{t("star")}</DropdownMenuItem>
            <DropdownMenuItem>{t("addLabel")}</DropdownMenuItem>
            <DropdownMenuItem>{t("mute")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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
          <Separator className="mt-auto" />
          <div className="p-4">
            <form>
              <div className="grid gap-4">
                <Textarea
                  className="p-4"
                  placeholder={t("replyTo", { name: fullEmail?.fromName ?? fullEmail?.fromEmail ?? "..." })}
                />
                <div className="flex items-center">
                  <Label
                    htmlFor="mute"
                    className="flex items-center gap-2 text-xs font-normal"
                  >
                    <Switch id="mute" aria-label={t("mute")} /> {t("muteThis")}
                  </Label>
                  <Button size="sm" className="ms-auto">
                    {t("send")}
                  </Button>
                </div>
              </div>
            </form>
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
