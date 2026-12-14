"use client";

import { DotsHorizontalIcon } from "@radix-ui/react-icons";
import { Row } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { taskSchema } from "../data/schema";
import { useRouter } from "next/navigation";
import AlertModal from "@/components/modals/alert-modal";
import { useState } from "react";
import {
  Eye,
  EyeOff,
  Glasses,
  Pencil,
  Trash,
} from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useTranslations } from "next-intl";

import UpdateProjectForm from "../forms/UpdateProject";
import { deleteProject } from "@/actions/projects/delete-project";
import { watchProject, unwatchProject } from "@/actions/projects/watch-project";
import { listErrorText } from "@/lib/list-action-error";

interface DataTableRowActionsProps<TData> {
  row: Row<TData>;
}

export function DataTableRowActions<TData>({
  row,
}: DataTableRowActionsProps<TData>) {
  const router = useRouter();
  const project = taskSchema.parse(row.original);
  const t = useTranslations("ProjectsPage");
  const tTable = useTranslations("DataTable");

  const [open, setOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [loading, setLoading] = useState(false);


  const onDelete = async () => {
    setLoading(true);
    try {
      const result = await deleteProject(project.id);
      if (result?.error) {
        toast.error(listErrorText(tTable, result.error));
      } else {
        toast.success(t("dataTable.deleted", { title: project.title }));
      }
    } catch (error) {
      toast.error(t("dataTable.deleteError"));
      console.log(error);
    } finally {
      router.refresh();
      setOpen(false);
      setLoading(false);
    }
  };

  const onWatch = async () => {
    setLoading(true);
    try {
      const result = await watchProject(project.id);
      if (result?.error) {
        toast.error(listErrorText(tTable, result.error));
      } else {
        toast.success(t("dataTable.watched", { title: project.title }));
      }
    } catch (error) {
      toast.error(t("dataTable.watchError"));
      console.log(error);
    } finally {
      setLoading(false);
    }
  };

  const onUnWatch = async () => {
    setLoading(true);
    try {
      const result = await unwatchProject(project.id);
      if (result?.error) {
        toast.error(listErrorText(tTable, result.error));
      } else {
        toast.success(t("dataTable.unwatched", { title: project.title }));
      }
    } catch (error) {
      toast.error(t("dataTable.watchError"));
      console.log(error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AlertModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onConfirm={onDelete}
        loading={loading}
      />
      <Sheet open={editOpen} onOpenChange={() => setEditOpen(false)}>
        <SheetContent className="max-w-3xl overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{t("dataTable.editProject")}</SheetTitle>
            <SheetDescription>
              {t("dataTable.editProjectDesc")}
            </SheetDescription>
          </SheetHeader>
          <div className="mt-6 space-y-4">
            <UpdateProjectForm initialData={project} openEdit={setEditOpen} />
          </div>
        </SheetContent>
      </Sheet>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="flex h-8 w-8 p-0 data-[state=open]:bg-muted"
          >
            <DotsHorizontalIcon className="h-4 w-4" />
            <span className="sr-only">{tTable("openMenu")}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[260px]">
          <DropdownMenuItem
            onClick={() => router.push(`/projects/boards/${project.id}`)}
          >
            <Glasses className="me-2 w-4 h-4" />
            {t("dataTable.viewDetail")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setEditOpen(true)}>
            <Pencil className="me-2 w-4 h-4" />
            {tTable("actions.edit")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onWatch}>
            <Eye className="me-2 w-4 h-4" />
            {t("dataTable.watchProject")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onUnWatch}>
            <EyeOff className="me-2 w-4 h-4" />
            {t("dataTable.stopWatching")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setOpen(true)}>
            <Trash className="me-2 w-4 h-4" />
            {tTable("actions.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
