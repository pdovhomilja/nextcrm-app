import { Button } from "@/components/ui/button";
import { getSessionAnyStatus } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import TryAgain from "./components/TryAgain";
import { Users } from "@prisma/client";
import {
  Card,
  CardContent,
  CardDescription,
  CardTitle,
} from "@/components/ui/card";

const PendingPage = async () => {
  const adminUsers: Users[] = await prismadb.users.findMany({
    where: {
      role: "admin",
      userStatus: "ACTIVE",
    },
  });

  const session = await getSessionAnyStatus();

  if (session?.user.userStatus !== "INACTIVE") {
    return redirect("/");
  }

  const t = await getTranslations("AuthPages");
  const appName = process.env.NEXT_PUBLIC_APP_NAME ?? "";

  return (
    <Card className="p-10 space-y- m-10">
      <CardTitle className="flex justify-center py-10">
        {t("inactiveTitle")}
      </CardTitle>
      <CardDescription className="py-3">
        {t("inactiveText", { appName })}
      </CardDescription>
      <CardContent>
        <h2 className="flex justify-center text-xl">{t("adminList")}</h2>
        <div className="flex flex-wrap justify-center">
          {adminUsers &&
            adminUsers?.map((user: Users) => (
              <div
                key={user.id}
                className="flex flex-col p-5 m-2 gap-3 border rounded-md"
              >
                <div>
                  <p className="font-bold">{user.name}</p>
                  <p>
                    <Link href={`mailto:  ${user.email}`}>{user.email}</Link>
                  </p>
                </div>
              </div>
            ))}
        </div>

        <div className="flex flex-col md:flex-row space-x-2 justify-center items-center pt-5">
          <Button asChild>
            <Link href="/sign-in">{t("loginOtherAccount")}</Link>
          </Button>
          <p>{t("or")}</p>
          <TryAgain />
        </div>
      </CardContent>
    </Card>
  );
};

export default PendingPage;
