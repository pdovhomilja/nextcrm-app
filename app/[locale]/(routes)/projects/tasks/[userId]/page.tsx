import { getTask } from "@/actions/projects/get-task";
import { getUserTasks } from "@/actions/projects/get-user-tasks";
import Container from "@/app/[locale]/(routes)/components/ui/Container";
import React from "react";
import { TasksDataTable } from "../components/data-table";
import { getSession } from "@/lib/auth-server";
import { getTranslations } from "next-intl/server";

type TaskDetailPageProps = {
  params: Promise<{
    userId: string;
    username: string;
  }>;
};

const TaskDetailPage = async (props: TaskDetailPageProps) => {
  const params = await props.params;
  const session = await getSession();
  const t = await getTranslations("ProjectsPage.tasks");
  const { userId } = params;

  const tasks: any = await getUserTasks(userId);

  return (
    <Container
      title={t("userTitle", { name: session?.user.name ?? "" })}
      description={t("userDescription")}
    >
      <TasksDataTable data={tasks} />
    </Container>
  );
};

export default TaskDetailPage;
