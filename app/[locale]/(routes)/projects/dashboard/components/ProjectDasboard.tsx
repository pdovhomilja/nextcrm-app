"use client";

import { useTranslations } from "next-intl";
import { taskPriorityText } from "@/lib/task-priority";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { isolate } from "@/i18n/isolate";
import Link from "next/link";

import { TeamConversations } from "../../tasks/viewtask/[taskId]/components/team-conversation";
import { toast } from "sonner";

import { useRouter } from "next/navigation";
import { getTaskDone } from "../../actions/get-task-done";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { CheckSquare, Eye, MessagesSquare, Pencil } from "lucide-react";
import UpdateTaskDialog from "../../dialogs/UpdateTask";
import { Button } from "@/components/ui/button";
import { Sections } from "@prisma/client";
import { ElementRef, useRef, useState } from "react";
import FormSheet from "@/components/sheets/form-sheet";

interface DashboardData {
  getTaskPastDue: Tasks[];
  getTaskPastDueInSevenDays: Tasks[];
}

export interface Tasks {
  id: string;
  title: string;
  content: string;
  dueDateAt: Date;
  priority: string;
  section: string;
  comments: Comment[];
}

export interface Comment {
  id: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectDashboardCockpit = ({
  dashboardData,
  boards,
  sections,
}: {
  dashboardData: DashboardData;
  boards: any;
  sections: Sections[];
}) => {
  const router = useRouter();
  const t = useTranslations("ProjectDashboardCards");
  const tb = useTranslations("ProjectBoard");
  const tc = useTranslations("Common");
  const tv = useTranslations("TaskViewActions");
  const ta = useTranslations("DataTable.actions");
  const tconv = useTranslations("TaskConversation");
  const priorityText = (p: string) => taskPriorityText(tc, p);

  const [updateOpenSheet, setUpdateOpenSheet] = useState(false);
  const closeRef = useRef<ElementRef<"button">>(null);

  //Actions
  const onDone = async (taskId: string) => {
    try {
      await getTaskDone(taskId);
    } catch (error) {
      toast.error(tc("error"));
    } finally {
      toast.success(tc("success"));
      router.refresh();
    }
  };

  //Console logs

  return (
    <div className="flex flex-col md:flex-row items-start justify-center h-full w-full overflow-auto">
      <div className="w-full md:w-1/2">
        <div>
          <h2 className="font-bold text-lg ">
            {t("dueToday", { count: dashboardData?.getTaskPastDue?.length ?? 0 })}
          </h2>
          {/*         <pre>
            <code>{JSON.stringify(dashboardData, null, 2)}</code>
          </pre> */}
        </div>

        {dashboardData?.getTaskPastDue?.map((task: Tasks) => (
          <Card key={task.id} className="m-2">
            <CardHeader>
              <CardTitle className="text-xl">
                {task.title === "" ? tb("untitled") : task.title}
              </CardTitle>
              <CardDescription>{task.content}</CardDescription>
            </CardHeader>
            <CardContent>
              <div
                className={
                  task.dueDateAt < new Date() ? "text-red-500 text-xs" : ""
                }
              >
                {isolate(t("dueDate", { date: formatInAppTimeZone(task.dueDateAt, "YYYY-MM-DD") }), formatInAppTimeZone(task.dueDateAt, "YYYY-MM-DD"))}
              </div>
              <div>
                <p
                  className={
                    task.priority === "normal"
                      ? `text-yellow-500`
                      : task.priority === "high"
                      ? `text-red-500`
                      : task.priority === "low"
                      ? `text-green-500`
                      : `text-slate-600`
                  }
                >
                  {t("priority", { value: priorityText(task.priority) })}
                </p>
              </div>
            </CardContent>
            <CardFooter className="space-x-2 ">
              <Link href={`/projects/tasks/viewtask/${task.id}`}>
                <Badge variant={"outline"}>
                  <Eye className="w-4 h-4 me-2" />
                  <span>{t("viewTask")}</span>
                </Badge>
              </Link>
              <Sheet>
                <SheetTrigger asChild>
                  <Badge variant={"outline"} className="cursor-pointer">
                    <MessagesSquare className="w-4 h-4 me-2" />
                    <span>{t("chat")}</span>
                  </Badge>
                </SheetTrigger>
                <SheetContent className="max-w-3xl overflow-y-auto">
                  <SheetHeader>
                    <SheetTitle>{tconv("title")}</SheetTitle>
                    <SheetDescription>
                      {t("collaborate")}
                    </SheetDescription>
                  </SheetHeader>
                  <div className="mt-6 space-y-4">
                    <TeamConversations taskId={task.id} data={task.comments} />
                  </div>
                </SheetContent>
              </Sheet>
              <Badge
                variant={"outline"}
                onClick={() => onDone(task.id)}
                className="cursor-pointer"
              >
                <CheckSquare className="w-4 h-4 me-2" />
                <span>{tv("markDone")}</span>
              </Badge>

              <FormSheet
                trigger={ta("edit")}
                title={t("updateTask")}
                description={tv("editDescription")}
                onClose={closeRef}
              >
                <UpdateTaskDialog
                  boards={boards}
                  boardId={
                    sections.find(
                      (section: Sections) => section.id === task.section
                    )?.board
                  }
                  initialData={task}
                  onDone={() => closeRef.current?.click()}
                />
                <div className="w-full justify-end items-end flex pt-2">
                  <Button
                    className="ms-auto"
                    variant={"destructive"}
                    onClick={() => closeRef.current?.click()}
                  >
                    {tc("close")}
                  </Button>
                </div>
              </FormSheet>
            </CardFooter>
          </Card>
        ))}
      </div>
      <div className="w-full pt-5 md:w-1/2 md:pt-0">
        <div>
          <h2 className="font-bold text-lg ">
            {t("dueInSevenDays", { count: dashboardData?.getTaskPastDueInSevenDays?.length ?? 0 })}
          </h2>
        </div>
        {dashboardData?.getTaskPastDueInSevenDays?.map((task: Tasks) => (
          <Card key={task.id} className="m-2">
            <CardHeader>
              <CardTitle className="text-xl">
                {task.title === "" ? tb("untitled") : task.title}
              </CardTitle>
              <CardDescription>{task.content}</CardDescription>
            </CardHeader>
            <CardContent>
              <div
                className={
                  task.dueDateAt < new Date()
                    ? "text-red-500 text-xs"
                    : "text-xs"
                }
              >
                {isolate(t("dueDate", { date: formatInAppTimeZone(task.dueDateAt, "YYYY-MM-DD") }), formatInAppTimeZone(task.dueDateAt, "YYYY-MM-DD"))}
              </div>
              <div>
                <p
                  className={
                    task.priority === "normal"
                      ? `text-yellow-500`
                      : task.priority === "high"
                      ? `text-red-500`
                      : task.priority === "low"
                      ? `text-green-500`
                      : `text-slate-600`
                  }
                >
                  {t("priority", { value: priorityText(task.priority) })}
                </p>
              </div>
            </CardContent>
            <CardFooter className="space-x-2">
              <Link href={`/projects/tasks/viewtask/${task.id}`}>
                <Badge variant={"outline"}>
                  <Eye className="w-4 h-4 me-2" />
                  <span>{t("viewTask")}</span>
                </Badge>
              </Link>

              <Sheet>
                <SheetTrigger asChild>
                  <Badge variant={"outline"} className="cursor-pointer">
                    <MessagesSquare className="w-4 h-4 me-2" />
                    <span>{t("chat")}</span>
                  </Badge>
                </SheetTrigger>

                <SheetContent className="max-w-3xl overflow-y-auto">
                  <SheetHeader>
                    <SheetTitle>{tconv("title")}</SheetTitle>
                    <SheetDescription>
                      {t("collaborate")}
                    </SheetDescription>
                  </SheetHeader>
                  <div className="mt-6 space-y-4">
                    <TeamConversations taskId={task.id} data={task.comments} />
                  </div>
                </SheetContent>
              </Sheet>

              <Badge variant={"outline"} onClick={() => onDone(task.id)} className="cursor-pointer">
                <CheckSquare className="w-4 h-4 me-2" />
                <span>{tv("markDone")}</span>
              </Badge>
              <Sheet>
                <SheetTrigger asChild>
                  <Badge variant={"outline"} className="cursor-pointer">
                    <Pencil className="w-4 h-4 me-2" />
                    <span>{ta("edit")}</span>
                  </Badge>
                </SheetTrigger>
                <SheetContent className="max-w-3xl overflow-y-auto">
                  <SheetHeader>
                    <SheetTitle>{tv("editTitle")}</SheetTitle>
                    <SheetDescription>
                      {tv("editDescription")}
                    </SheetDescription>
                  </SheetHeader>
                  <div className="mt-6 space-y-4">
                    <UpdateTaskDialog
                      boards={boards}
                      initialData={task}
                    />
                  </div>
                </SheetContent>
              </Sheet>
            </CardFooter>
          </Card>
        ))}
      </div>
    </div>
  );
};

export default ProjectDashboardCockpit;
