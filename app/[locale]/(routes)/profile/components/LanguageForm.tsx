"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { appLocale } from "@/i18n/intl-locale";
import { useRouter, usePathname } from "@/i18n/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { mappedErrorText } from "@/lib/list-action-error";
import { setLanguage } from "@/actions/user/set-language";

export function LanguageForm({ userId }: { userId: string }) {
  const locale = appLocale(useLocale());
  const router = useRouter();
  const pathname = usePathname();
  const [isLoading, setIsLoading] = useState(false);
  const t = useTranslations("LanguageSelector");
  const tCommon = useTranslations("Common");
  const tTable = useTranslations("DataTable");

  const languages = [
    { label: t("english"), value: "en" },
    { label: t("czech"), value: "cz" },
    { label: t("german"), value: "de" },
    { label: t("ukrainian"), value: "uk" },
    { label: t("norwegian"), value: "nb" },
    { label: t("arabic"), value: "ar" },
    { label: t("swedish"), value: "sv" },
    { label: t("hungarian"), value: "hu" },
  ];

  async function handleChange(language: string) {
    setIsLoading(true);
    try {
      const result = await setLanguage({ userId, language });
      if (result.error) {
        toast.error(mappedErrorText(tTable, result.error, tCommon("somethingWentWrong")));
        setIsLoading(false);
        return;
      }
      toast.success(t("changedTo", { language }));
      router.replace(pathname, { locale: language });
    } catch (e) {
      toast.error(t("error"));
      setIsLoading(false);
    }
  }

  return (
    <div className="flex space-x-5 w-full p-5 items-end">
      <Select defaultValue={locale} onValueChange={handleChange} disabled={isLoading}>
        <SelectTrigger className="w-[200px]">
          <SelectValue placeholder={t("selectPlaceholder")} />
        </SelectTrigger>
        <SelectContent>
          {languages.map((lang) => (
            <SelectItem key={lang.value} value={lang.value}>
              {lang.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
