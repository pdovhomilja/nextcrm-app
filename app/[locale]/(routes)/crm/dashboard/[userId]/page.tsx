import { getSession } from "@/lib/auth-server";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import React from "react";
import { isolate } from "@/i18n/isolate";
import Container from "../../../components/ui/Container";
import { getAccountsTasks } from "@/actions/crm/account/get-tasks";
import { getUserCRMTasks } from "@/actions/crm/tasks/get-user-tasks";

const UserCRMDashboard = async () => {
  const session = await getSession();
  const t = await getTranslations("CrmDashboardPage");

  if (!session) {
    redirect("/auth/signin");
  }

  const task = await getUserCRMTasks(session.user.id);

  return (
    <div>
      <Container
        title={isolate(t("inProgressTitle", { name: session.user.name }), session.user.name)}
        description={t("salesDataDescription")}
      >
        <div className="grid grid-cols-2 w-full ">
          <div className="">{t("callsOverview")}</div>
          <div className="">
            <h1>{t("accountTasks")}</h1>
            <pre>{JSON.stringify(task, null, 2)}</pre>
          </div>
          <div className="">{t("meetingsOverview")}</div>
          <div className="">
            <h1></h1>
          </div>
          <div className="">{t("leadsOverview")}</div>
          <div className="">
            <h1></h1>
          </div>
        </div>
      </Container>
    </div>
  );
};

export default UserCRMDashboard;
