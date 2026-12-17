import { formatInAppTimeZone } from "@/i18n/time-zone";

import { getDocuments } from "@/actions/documents/get-documents";
import { extractDocuments } from "@/lib/junction-helpers";

import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

import { TeamConversations } from "./components/team-conversation";
import { TaskDataTable } from "./components/data-table";
import { getCrMTask } from "@/actions/crm/account/get-task";
import { getTranslations } from "next-intl/server";

type TaskPageProps = {
  params: Promise<{
    taskId: string;
  }>;
};

const CRMTaskPage = async (props: TaskPageProps) => {
  const t = await getTranslations("ProjectsPage.taskDocuments");
  const tp = await getTranslations("TaskDetailPage");
  const tl = await getTranslations("TaskDetailLabels");
  const tc = await getTranslations("Common");
  const td = await getTranslations("DataTable.columns");
  const tcd = await getTranslations("CrmDetail");
  const priorityText = (p: string | null) =>
    p && ["low", "normal", "medium", "high", "critical"].includes(p) ? tc(p as "low") : p;
  const params = await props.params;
  const { taskId } = params;
  // getCrMTask already fetches CRM-scoped comments via the Prisma relation
  // on crm_Accounts_Tasks — do not call the Projects-module getTaskComments
  // from here, that's a cross-module boundary violation.
  const task: any = await getCrMTask(taskId);
  const taskDocuments = extractDocuments(task?.documents ?? []);
  const documents: any = await getDocuments();
  const comments = task?.comments ?? [];

  return (
    <div className="flex flex-col md:flex-row w-full px-2 space-x-2 ">
      <div className="flex flex-col w-full md:w-2/3">
        <h4 className="scroll-m-20 text-xl font-semibold tracking-tight py-5">
          {tp("heading")}
        </h4>
        <div className="w-full border rounded-lg mb-5">
          {/*          <pre>
            <code>{JSON.stringify(task, null, 2)}</code>
          </pre> */}
          <table className="min-w-full text-sm">
            <thead>
              <tr>
                <th className="py-2 px-4 border-b font-semibold">
                  <span className="flex justify-start">{tp("property")}</span>
                </th>
                <th className="py-2 px-4 border-b font-semibold">
                  <span className="flex justify-start">{tp("value")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="py-2 px-4 border-b">{tl("id")}</td>
                <td className="py-2 px-4 border-b">{task.id}</td>
              </tr>
              <tr>
                <td className="py-2 px-4 border-b">{td("dateCreated")}</td>
                <td className="py-2 px-4 border-b">
                  {formatInAppTimeZone(task.createdAt, "YYYY-MM-DD")}
                </td>
              </tr>
              <tr>
                <td className="py-2 px-4 border-b">{tp("dateDue")}</td>
                <td className="py-2 px-4 border-b">
                  {formatInAppTimeZone(task.dueDateAt, "YYYY-MM-DD")}
                </td>
              </tr>
              <tr>
                <td className="py-2 px-4 border-b">{tp("dateModified")}</td>
                <td className="py-2 px-4 border-b">
                  {formatInAppTimeZone(task.lastEditedAt, "YYYY-MM-DD")}
                </td>
              </tr>
              <tr>
                <td className="py-2 px-4 border-b">{td("priority")}</td>
                <td className="py-2 px-4 border-b">
                  <Badge
                    variant={
                      task.priority === "high" ? `destructive` : `outline`
                    }
                  >
                    {priorityText(task.priority)}
                  </Badge>
                </td>
              </tr>
              <tr>
                <td className="py-2 px-4 border-b">{td("title")}</td>
                <td className="py-2 px-4 border-b">{task.title}</td>
              </tr>
              <tr>
                <td className="py-2 px-4 border-b">{tp("content")}</td>
                <td className="py-2 px-4 border-b">{task.content}</td>
              </tr>
              <tr>
                <td className="py-2 px-4 border-b">{td("assignedTo")}</td>
                <td className="py-2 px-4 border-b">
                  {task.assigned_user?.name || tcd("notAssigned")}
                </td>
              </tr>
            </tbody>
          </table>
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
        <TeamConversations data={comments} taskId={task.id} />
      </div>
    </div>
  );
};

export default CRMTaskPage;
