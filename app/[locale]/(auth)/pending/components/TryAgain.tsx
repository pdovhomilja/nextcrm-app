"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";

const TryAgain = () => {
  const router = useRouter();
  const t = useTranslations("AuthPages");
  return <Button onClick={() => router.refresh()}>{t("tryAgain")}</Button>;
};

export default TryAgain;
