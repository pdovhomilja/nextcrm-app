"use client";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { UserSearchCombobox } from "@/components/ui/user-search-combobox";

import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Icons } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";

import { format } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { dateFnsLocale } from "@/i18n/date-fns-locale";
import { zodErrorMap } from "@/i18n/zod-error-map";
import { listErrorText } from "@/lib/list-action-error";
import { CalendarIcon } from "lucide-react";
import { useRouter } from "next/navigation";

import React, { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { updateTask } from "@/actions/projects/update-task";

type Props = {
  boards: any;
  boardId?: string;
  initialData: any;
  onDone?: () => void;
};

const UpdateTaskDialog = ({
  boards,
  boardId,
  initialData,
  onDone,
}: Props) => {
  const [isLoading, setIsLoading] = useState(false);
  const t = useTranslations("ProjectsPage");
  const c = useTranslations("Common");
  const v = useTranslations("Validation");
  const tTable = useTranslations("DataTable");
  const locale = useLocale();

  const [isMounted, setIsMounted] = useState(false);

  const router = useRouter();

  const formSchema = z.object({
    title: z.string().min(3).max(255),
    user: z.string().min(3).max(255),
    dueDateAt: z.date(),
    priority: z.string().min(3).max(10),
    content: z.string().min(3).max(500),
    boardId: z.string().min(3).max(255),
  });

  type UpdatedTaskForm = z.infer<typeof formSchema>;

  const form = useForm<UpdatedTaskForm>({
    resolver: zodResolver(formSchema, { error: zodErrorMap(v) }),
    defaultValues: {
      title: initialData.title,
      user: initialData.user,
      dueDateAt: initialData.dueDateAt,
      priority: initialData.priority,
      content: initialData.content,
      boardId: boardId,
    },
  });

  useEffect(() => {
    setIsMounted(true);
  }, []);

  if (!isMounted) {
    return null;
  }

  //Actions
  console.log("BoardId:", boardId);

  const onSubmit = async (data: UpdatedTaskForm) => {
    setIsLoading(true);
    try {
      const result = await updateTask({
        taskId: initialData.id,
        ...data,
      });
      if (result?.error) {
        toast.error(listErrorText(tTable, result.error));
      } else {
        toast.success(t("newTask.updated", { title: data.title }));
      }
    } catch (error: any) {
      toast.error(error?.message);
    } finally {
      setIsLoading(false);
      onDone && onDone();
      router.refresh();
    }
  };

  return (
    <div className="flex flex-col space-y-2 w-full ">
      {/*
      <pre>
        <code>{JSON.stringify(form.formState.errors, null, 2)}</code>
      </pre>
      <div>
        <pre>
          {JSON.stringify(
            {
              boards,
            },
            null,
            2
          )}
        </pre>
      </div> */}
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="h-full w-full space-y-3"
        >
          <div className="flex flex-col space-y-3">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("newTask.idLabel", { id: initialData.id })}</FormLabel>
                  <FormControl>
                    <Input
                      disabled={isLoading}
                      placeholder={t("newTask.namePlaceholder")}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="content"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("newTask.descLabel")}</FormLabel>
                  <FormControl>
                    <Textarea
                      disabled={isLoading}
                      placeholder={t("newTask.descPlaceholder")}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="dueDateAt"
              render={({ field }) => (
                <FormItem className="flex flex-col">
                  <FormLabel>{t("newTask.dueDateLabel")}</FormLabel>
                  <Popover>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <Button
                          variant={"outline"}
                          className={cn(
                            "w-[240px] ps-3 text-start font-normal",
                            !field.value && "text-muted-foreground"
                          )}
                        >
                          {field.value ? (
                            format(field.value, "PPP", { locale: dateFnsLocale(locale) })
                          ) : (
                            <span>{c("pickDate")}</span>
                          )}
                          <CalendarIcon className="ms-auto h-4 w-4 opacity-50" />
                        </Button>
                      </FormControl>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={field.value}
                        //@ts-ignore
                        //TODO: fix this
                        onSelect={field.onChange}
                        disabled={(date) => date < new Date("1900-01-01")}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="user"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{c("assignedTo")}</FormLabel>
                  <FormControl>
                    <UserSearchCombobox
                      value={field.value ?? ""}
                      onChange={field.onChange}
                      placeholder={t("newTask.assignedToPlaceholder")}
                      disabled={isLoading}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="priority"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{c("priorityLabel")}</FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    defaultValue={field.value}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={c("priorityPlaceholder")} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="low">{c("low")}</SelectItem>
                      <SelectItem value="medium">{c("medium")}</SelectItem>
                      <SelectItem value="high">{c("high")}</SelectItem>
                      <SelectItem value="critical">{c("critical")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          <div className="flex w-full justify-end space-x-2 pt-2">
            <Button type="submit" disabled={isLoading}>
              {isLoading ? (
                <Icons.spinner className="animate-spin" />
              ) : (
                c("update")
              )}
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
};

export default UpdateTaskDialog;
