import { getTask } from "@/actions/projects/get-task";
import React from "react";
import { formatInAppTimeZone } from "@/i18n/time-zone";

import { getDocuments } from "@/actions/documents/get-documents";
import { getTaskComments } from "@/actions/projects/get-task-comments";
import { getTaskDocuments } from "@/actions/projects/get-task-documents";

import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

import { TeamConversations } from "./components/team-conversation";
import { TaskDataTable } from "./components/data-table";

import TaskViewActions from "./components/TaskViewActions";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Calendar, Shield, User } from "lucide-react";
import { prismadb } from "@/lib/prisma";
import { getBoards } from "@/actions/projects/get-boards";
import { getSession } from "@/lib/auth-server";
import { getTranslations } from "next-intl/server";

type TaskPageProps = {
  params: Promise<{
    taskId: string;
  }>;
};

const TaskPage = async (props: TaskPageProps) => {
  const t = await getTranslations("ProjectsPage.taskDocuments");
  const tp = await getTranslations("TaskDetailPage");
  const tc = await getTranslations("Common");
  const tst = await getTranslations("ProjectsPage.tasks.status");
  const tps = (s: string) => (["ACTIVE", "PENDING", "COMPLETE"].includes(s) ? tst(s as "ACTIVE") : s);
  const td = await getTranslations("DataTable.columns");
  const tcd = await getTranslations("CrmDetail");
  const priorityText = (p: string | null) =>
    p && ["low", "normal", "medium", "high", "critical"].includes(p) ? tc(p as "low") : p;
  const params = await props.params;
  const session = await getSession();
  const user = session?.user;

  const { taskId } = params;
  const task: any = await getTask(taskId);
  const [taskDocuments, documents, comments, boards] = await Promise.all([
    getTaskDocuments(taskId),
    getDocuments(),
    getTaskComments(taskId),
    getBoards(user?.id!),
  ]);
  const creatorUser = task?.createdBy
    ? await prismadb.users.findFirst({
        where: { id: task.createdBy },
        select: { name: true },
      })
    : null;

  //console.log(taskDocuments, "taskDocuments");

  return (
    <div className="flex flex-col md:flex-row w-full px-2 space-x-2 ">
      <div className="flex flex-col w-full md:w-2/3">
        <div className="w-full border rounded-lg mb-5">
          {/*           <pre>
            <code>{JSON.stringify(task, null, 2)}</code>
          </pre> */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>{task.title}</CardTitle>
              <CardDescription>{task.content}</CardDescription>
            </CardHeader>
            <CardContent>
              <div>
                <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                  <Calendar className="mt-px h-5 w-5" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium leading-none">
                      {td("dateCreated")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {formatInAppTimeZone(task.createdAt, "YYYY-MM-DD HH:mm")}
                    </p>
                  </div>
                </div>
                <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                  <Calendar className="mt-px h-5 w-5" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium leading-none">{tp("dateDue")}</p>
                    <p className="text-sm text-muted-foreground">
                      {formatInAppTimeZone(task.dueDateAt, "YYYY-MM-DD HH:mm")}
                    </p>
                  </div>
                </div>
                <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                  <Calendar className="mt-px h-5 w-5" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium leading-none">
                      {tp("dateModified")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {formatInAppTimeZone(task.lastEditedAt, "YYYY-MM-DD HH:mm")}
                    </p>
                  </div>
                </div>
                <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                  <Shield className="mt-px h-5 w-5" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium leading-none">{td("priority")}</p>
                    <Badge
                      variant={
                        task.priority === "high" ? `destructive` : `outline`
                      }
                    >
                      {priorityText(task.priority)}
                    </Badge>
                  </div>
                </div>
                <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                  <Shield className="mt-px h-5 w-5" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium leading-none">{td("status")}</p>
                    <Badge
                      variant={
                        task.taskStatus === "COMPLETE"
                          ? `destructive`
                          : `outline`
                      }
                    >
                      {tps(task.taskStatus)}
                    </Badge>
                  </div>
                </div>
                <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                  <User className="mt-px h-5 w-5" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium leading-none">
                      {td("assignedTo")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {task.assigned_user?.name || tcd("notAssigned")}
                    </p>
                  </div>
                </div>
                <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                  <User className="mt-px h-5 w-5" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium leading-none">
                      {tcd("createdBy")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {creatorUser?.name || tp("unknown")}
                    </p>
                  </div>
                </div>
              </div>
            </CardContent>
            <CardFooter className="space-x-2">
              <TaskViewActions
                taskId={taskId}
                boards={boards}
                initialData={task}
              />
            </CardFooter>
          </Card>
        </div>
        {/*         <pre>
          <code>{JSON.stringify(taskDocuments, null, 2)}</code>
        </pre> */}
        <h4 className="scroll-m-20 text-xl font-semibold tracking-tight py-5">
          {t("title", { count: taskDocuments.length })}
        </h4>
        <TaskDataTable data={taskDocuments} connected />
        <Separator />
        <h4 className="scroll-m-20 text-xl font-semibold tracking-tight py-5">
          {t("available", { count: documents.length })}
        </h4>
        <TaskDataTable data={documents} />
      </div>

      <div className="w-full md:w-1/3">
        <TeamConversations data={comments as any} taskId={task.id} />
      </div>
    </div>
  );
};

export default TaskPage;
