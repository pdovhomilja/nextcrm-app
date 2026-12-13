"use client";

import * as z from "zod";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { sendFeedback } from "@/actions/feedback/send-feedback";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormDescription,
  FormMessage,
} from "@/components/ui/form";
import { Button } from "@/components/ui/button";

import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Icons } from "@/components/ui/icons";

interface FeedbackFormProps {
  setOpen: (open: boolean) => void;
}

const FeedbackForm = ({ setOpen }: FeedbackFormProps) => {
  const t = useTranslations("AppShell.feedback");
  const tCommon = useTranslations("Common");
  const [loading, setLoading] = useState(false);

  const formSchema = z.object({
    feedback: z
      .string({ message: t("errors.required") })
      .min(1, { message: t("errors.required") }),
  });

  const form = useForm({
    resolver: zodResolver(formSchema),
  });

  const onSubmit = async (data: any) => {
    setLoading(true);
    try {
      const result = await sendFeedback({ feedback: data.feedback });
      if (result?.error) {
        toast.error(t(`errors.${result.error}`));
      } else {
        toast.success(t("thanks"));
        setOpen(false);
      }
    } catch (error) {
      console.error(error);
      toast.error(t("errors.unexpected"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
        <FormField
          control={form.control}
          name="feedback"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("label")}</FormLabel>
              <FormControl>
                <Textarea
                  placeholder={t("placeholder")}
                  disabled={loading}
                  {...field}
                />
              </FormControl>
              <FormDescription className="text-xs text-muted-foreground">
                {t("description")}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="flex justify-end space-x-2">
          <Button
            variant={"outline"}
            onClick={() => setOpen(false)}
            disabled={loading}
          >
            {tCommon("cancel")}
          </Button>
          <Button type="submit" variant={"secondary"} disabled={loading}>
            {loading ? (
              <div className="flex space-x-2">
                <Icons.spinner className="h-4 w-4 animate-spin" />
                <span>{t("sending")}</span>
              </div>
            ) : (
              t("submit")
            )}
          </Button>
        </div>
      </form>
    </Form>
  );
};

export default FeedbackForm;
