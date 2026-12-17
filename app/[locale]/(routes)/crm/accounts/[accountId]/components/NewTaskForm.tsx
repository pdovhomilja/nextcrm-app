"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";

import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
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
import { SheetTrigger } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { crm_Accounts } from "@prisma/client";
import { format } from "date-fns";
import { CalendarIcon } from "lucide-react";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";
import { dateFnsLocale } from "@/i18n/date-fns-locale";

import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodErrorMap } from "@/i18n/zod-error-map";
import { UserSearchCombobox } from "@/components/ui/user-search-combobox";
import { createTask } from "@/actions/crm/accounts/create-task";

interface NewTaskFormProps {
  account: crm_Accounts | null;
  onFinish: () => void;
}

const NewTaskForm = ({ account, onFinish }: NewTaskFormProps) => {
  const [isLoading, setIsLoading] = useState(false);
  const [date, setDate] = useState<Date>();

  const router = useRouter();
  const t = useTranslations("CrmTaskForm");
  const c = useTranslations("Common");
  const tTable = useTranslations("DataTable");
  const v = useTranslations("Validation");
  const locale = useLocale();


  const formSchema = z.object({
    title: z.string().min(3).max(255),
    user: z.string().min(3).max(255),
    account: z.string(),
    dueDateAt: z.date().optional(),
    priority: z.string().min(3).max(10),
    content: z.string().min(3).max(500),
  });

  type NewAccountFormValues = z.infer<typeof formSchema>;

  const form = useForm<NewAccountFormValues>({
    resolver: zodResolver(formSchema, { error: zodErrorMap(v) }),
    defaultValues: {
      account: account?.id || "",
    },
  });

  const onSubmit = async (data: NewAccountFormValues) => {
    setIsLoading(true);
    try {
      const result = await createTask(data);
      if (result?.error) {
        toast.error(listErrorText(tTable, result.error));
      } else {
        toast.success(t("createSuccess", { title: data.title }));
      }
    } catch {
      toast.error(t("createFailed"));
    } finally {
      setIsLoading(false);
      onFinish();
      router.refresh();
    }
  };

  return (
    <div className="flex flex-col">
      {isLoading ? (
        <div className="flex flex-col gap-2 py-4">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      ) : (
        <div className="flex w-full ">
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
                      <FormLabel>{t("name")}</FormLabel>
                      <FormControl>
                        <Input
                          disabled={isLoading}
                          placeholder={t("namePlaceholder")}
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
                      <FormLabel>{t("description")}</FormLabel>
                      <FormControl>
                        <Textarea
                          disabled={isLoading}
                          placeholder={t("descriptionPlaceholder")}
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
                      <FormLabel>{t("dueDate")}</FormLabel>
                      <FormControl>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant={"outline"}
                              className={cn(
                                "w-[240px] justify-start text-start font-normal",
                                !date && "text-muted-foreground"
                              )}
                            >
                              {field.value ? (
                                format(field.value, "PPP", { locale: dateFnsLocale(locale) })
                              ) : (
                                <span>{c("pickDate")}</span>
                              )}
                              <CalendarIcon className="ms-auto h-4 w-4 opacity-50" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0" align="start">
                            <Calendar
                              mode="single"
                              selected={field.value}
                              onSelect={field.onChange}
                              initialFocus
                            />
                          </PopoverContent>
                        </Popover>
                      </FormControl>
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
                          placeholder={c("selectUser")}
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
                      <FormLabel>{t("priority")}</FormLabel>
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
                <SheetTrigger asChild>
                  <Button variant={"destructive"}>{c("close")}</Button>
                </SheetTrigger>
                <Button type="submit">{c("create")}</Button>
              </div>
            </form>
          </Form>
        </div>
      )}
    </div>
  );
};

export default NewTaskForm;
