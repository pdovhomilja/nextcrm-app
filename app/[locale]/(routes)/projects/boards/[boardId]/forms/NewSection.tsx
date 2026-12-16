"use client";

import { z } from "zod";
import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";

import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@/components/ui/form";

import { Input } from "@/components/ui/input";
import { Icons } from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { zodErrorMap } from "@/i18n/zod-error-map";
import { listErrorText } from "@/lib/list-action-error";
import { DialogClose } from "@radix-ui/react-dialog";
import { createSection } from "@/actions/projects/create-section";

type NewSectionFormProps = {
  boardId: string;
  onClose: () => void;
};

const NewSectionForm = ({ boardId, onClose }: NewSectionFormProps) => {
  const t = useTranslations("ProjectsPage");
  const c = useTranslations("Common");
  const v = useTranslations("Validation");
  const tTable = useTranslations("DataTable");
  const [isLoading, setIsLoading] = useState(false);

  const [isMounted, setIsMounted] = useState(false);

  const router = useRouter();

  const formSchema = z.object({
    title: z.string().min(3).max(255),
  });

  type NewAccountFormValues = z.infer<typeof formSchema>;

  const form = useForm<NewAccountFormValues>({
    resolver: zodResolver(formSchema, { error: zodErrorMap(v) }),
  });

  useEffect(() => {
    setIsMounted(true);
  }, []);

  if (!isMounted) {
    return null;
  }
  //Actions

  const onSubmit = async (data: NewAccountFormValues) => {
    setIsLoading(true);
    try {
      const result = await createSection({ boardId, title: data.title });
      if (result?.error) {
        toast.error(listErrorText(tTable, result.error));
      } else {
        toast.success(t("newSection.created", { title: data.title }));
      }
    } catch (error: any) {
      toast.error(error?.message);
    } finally {
      form.reset({
        title: "",
      });
      setIsLoading(false);
      router.refresh();
      onClose();
    }
  };
  return (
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
                <FormControl>
                  <Input
                    disabled={isLoading}
                    placeholder={t("newSection.namePlaceholder")}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <div className="flex w-full justify-end space-x-2 pt-2">
          <DialogClose asChild>
            <Button variant={"destructive"}>{c("cancel")}</Button>
          </DialogClose>
          <Button type="submit" disabled={isLoading}>
            {isLoading ? (
              <div className="flex space-x-5">
                <Icons.spinner className="animate-spin" />
              </div>
            ) : (
              <span>{c("create")}</span>
            )}
          </Button>
        </div>
      </form>
    </Form>
  );
};

export default NewSectionForm;
