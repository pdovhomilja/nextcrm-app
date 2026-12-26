import React from "react";
import Link from "next/link";
import { getSession } from "@/lib/auth-server";

import { getBoards } from "@/actions/projects/get-boards";

import NewTaskDialog from "../dialogs/NewTask";
import NewProjectDialog from "../dialogs/NewProject";

import { Button } from "@/components/ui/button";
import H2Title from "@/components/typography/h2";

import { ProjectsDataTable } from "../table-components/data-table";
import { getTranslations } from "next-intl/server";

const ProjectsView = async () => {
  const session = await getSession();
  const t = await getTranslations("ProjectsPage");

  if (!session) return null;

  const userId = session.user.id;

  const boards: any = await getBoards(userId!);

  return (
    <>
      <div className="flex gap-2 py-10">
        <NewProjectDialog
          templates={boards
            .filter((board: any) => board.isTemplate)
            .map(({ id, title }: any) => ({ id, title }))}
        />
        <NewTaskDialog boards={boards} />
        <Button asChild>
          <Link href="/projects/tasks">{t("allTasks")}</Link>
        </Button>
        <Button asChild>
          <Link href={`/projects/tasks/${userId}`}>{t("myTasks")}</Link>
        </Button>
        <Button asChild>
          <Link href="/projects/dashboard">{t("dashboard")}</Link>
        </Button>
      </div>
      <div className="pt-2 space-y-3">
        <H2Title>{t("projects")}</H2Title>
        <ProjectsDataTable data={boards} />
      </div>
    </>
  );
};

export default ProjectsView;
