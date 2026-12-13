import React from "react";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { HelpCircle } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "./ui/button";
import { DiscordLogoIcon, GitHubLogoIcon } from "@radix-ui/react-icons";

const SupportComponent = () => {
  const t = useTranslations("AppShell.support");

  return (
    <Popover>
      <PopoverTrigger className="border rounded-md p-3">
        <HelpCircle className="cursor-pointer w-4 h-4" />
      </PopoverTrigger>
      <PopoverContent
        className="flex flex-col space-y-2 mt-3 min-w-[400px]"
        align={"end"}
      >
        <div className="flex w-full justify-between items-center gap-2">
          <span className="text-sm">{t("help")}</span>
          <Button asChild variant={"secondary"}>
            <Link
              className="border rounded-md p-2"
              href={process.env.NEXT_PUBLIC_DISCORD_INVITE_URL || "#"}
              target="_blank"
            >
              <DiscordLogoIcon />
            </Link>
          </Button>
        </div>
        <div className="flex w-full justify-between items-center gap-2">
          <span className="text-sm ">{t("bug")}</span>
          <Button asChild variant={"secondary"}>
            <Link
              className="border rounded-md p-2"
              href={process.env.NEXT_PUBLIC_GITHUB_ISSUES_URL || "#"}
              target="_blank"
            >
              <GitHubLogoIcon />
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default SupportComponent;
