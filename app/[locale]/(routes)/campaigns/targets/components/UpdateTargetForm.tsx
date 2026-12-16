"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { format } from "date-fns";
import { dateFnsLocale } from "@/i18n/date-fns-locale";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { updateTarget } from "@/actions/crm/targets/update-target";
import { convertTarget } from "@/actions/crm/targets/convert-target";
import { listErrorText } from "@/lib/list-action-error";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type UpdateTargetFormProps = {
  initialData: any;
  setOpen: (value: boolean) => void;
};

// Sample values shown as placeholders; they are data, not text to translate.
const SAMPLE_COMPANY = "Acme Corp";
const SAMPLE_INDUSTRY = "SaaS";

export function UpdateTargetForm({ initialData, setOpen }: UpdateTargetFormProps) {
  const tf = useTranslations("CampaignsPage.targets.form");
  const c = useTranslations("Common");
  const locale = useLocale();
  const router = useRouter();
  const tTable = useTranslations("DataTable");
  const [converting, setConverting] = useState(false);

  const handleConvert = async () => {
    setConverting(true);
    const result = await convertTarget(initialData.id);
    setConverting(false);
    if ("error" in result) {
      toast.error(listErrorText(tTable, result.error));
    } else {
      toast.success(result.contactId ? tf("convertedWithContact") : tf("convertedAccountOnly"));
      router.refresh();
    }
  };

  const formSchema = z.object({
    first_name: z.string().optional(),
    last_name: z.string().min(1, tf("lastNameRequired")),
    email: z.string().optional(),
    mobile_phone: z.string().optional(),
    office_phone: z.string().optional(),
    company: z.string().optional(),
    company_website: z.string().optional(),
    personal_website: z.string().optional(),
    position: z.string().optional(),
    social_x: z.string().optional(),
    social_linkedin: z.string().optional(),
    social_instagram: z.string().optional(),
    social_facebook: z.string().optional(),
    personal_email: z.string().optional(),
    company_email:  z.string().optional(),
    company_phone:  z.string().optional(),
    city:           z.string().optional(),
    country:        z.string().optional(),
    industry:       z.string().optional(),
    employees:      z.string().optional(),
    description:    z.string().optional(),
    status: z.boolean(),
  });

  type UpdateTargetFormValues = z.infer<typeof formSchema>;

  const form = useForm<UpdateTargetFormValues>({
    resolver: zodResolver(formSchema),
    mode: "onBlur",
    defaultValues: {
      first_name: initialData.first_name || "",
      last_name: initialData.last_name || "",
      email: initialData.email || "",
      mobile_phone: initialData.mobile_phone || "",
      office_phone: initialData.office_phone || "",
      company: initialData.company || "",
      company_website: initialData.company_website || "",
      personal_website: initialData.personal_website || "",
      position: initialData.position || "",
      social_x: initialData.social_x || "",
      social_linkedin: initialData.social_linkedin || "",
      social_instagram: initialData.social_instagram || "",
      social_facebook: initialData.social_facebook || "",
      personal_email: initialData?.personal_email || "",
      company_email: initialData?.company_email || "",
      company_phone: initialData?.company_phone || "",
      city: initialData?.city || "",
      country: initialData?.country || "",
      industry: initialData?.industry || "",
      employees: initialData?.employees || "",
      description: initialData?.description || "",
      status: initialData.status ?? true,
    },
  });

  const onSubmit = async (data: UpdateTargetFormValues) => {
    const result = await updateTarget({ id: initialData.id, ...data });
    if (result?.error) {
      form.setError("root.serverError", { message: listErrorText(tTable, result.error) });
    } else {
      toast.success(tf("updateSuccess"));
      setOpen(false);
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 px-2">
        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="first_name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{tf("firstName")}</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder={c("sampleFirstName")} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="last_name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{tf("lastName")} *</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder={c("sampleLastName")} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{tf("email")}</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder="john@example.com" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="mobile_phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{tf("mobilePhone")}</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder="+1 234 567 890" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="office_phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{tf("officePhone")}</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder="+1 234 567 891" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="position"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{tf("position")}</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder={tf("positionPlaceholder")} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="company"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{tf("company")}</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder={SAMPLE_COMPANY} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="company_website"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{tf("companyWebsite")}</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder="https://acme.com" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <FormField
          control={form.control}
          name="personal_website"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{tf("personalWebsite")}</FormLabel>
              <FormControl>
                <Input disabled={form.formState.isSubmitting} placeholder="https://johndoe.com" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="social_linkedin"
            render={({ field }) => (
              <FormItem>
                <FormLabel>LinkedIn</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder="https://linkedin.com/in/john" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="social_x"
            render={({ field }) => (
              <FormItem>
                <FormLabel>X (Twitter)</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder="https://x.com/john" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="social_instagram"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Instagram</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder="https://instagram.com/john" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="social_facebook"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Facebook</FormLabel>
                <FormControl>
                  <Input disabled={form.formState.isSubmitting} placeholder="https://facebook.com/john" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FormField control={form.control} name="personal_email" render={({ field }) => (
            <FormItem><FormLabel>{tf("personalEmail")}</FormLabel>
              <FormControl><Input placeholder="john@personal.com" {...field} value={field.value ?? ''} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="company_email" render={({ field }) => (
            <FormItem><FormLabel>{tf("companyEmail")}</FormLabel>
              <FormControl><Input placeholder="info@company.com" {...field} value={field.value ?? ''} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>
        <FormField control={form.control} name="company_phone" render={({ field }) => (
          <FormItem><FormLabel>{tf("companyPhone")}</FormLabel>
            <FormControl><Input placeholder="+1 800 000 0000" {...field} value={field.value ?? ''} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <div className="grid grid-cols-2 gap-4">
          <FormField control={form.control} name="city" render={({ field }) => (
            <FormItem><FormLabel>{tf("city")}</FormLabel>
              <FormControl><Input placeholder={tf("cityPlaceholder")} {...field} value={field.value ?? ''} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="country" render={({ field }) => (
            <FormItem><FormLabel>{tf("country")}</FormLabel>
              <FormControl><Input placeholder={tf("countryPlaceholder")} {...field} value={field.value ?? ''} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FormField control={form.control} name="industry" render={({ field }) => (
            <FormItem><FormLabel>{tf("industry")}</FormLabel>
              <FormControl><Input placeholder={SAMPLE_INDUSTRY} {...field} value={field.value ?? ''} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
          <FormField control={form.control} name="employees" render={({ field }) => (
            <FormItem><FormLabel>{tf("employees")}</FormLabel>
              <FormControl><Input placeholder="50-200" {...field} value={field.value ?? ''} /></FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>
        <FormField control={form.control} name="description" render={({ field }) => (
          <FormItem><FormLabel>{c("description")}</FormLabel>
            <FormControl><Input placeholder={tf("descriptionPlaceholder")} {...field} value={field.value ?? ''} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
        <FormField
          control={form.control}
          name="status"
          render={({ field }) => (
            <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
              <div className="space-y-0.5">
                <FormLabel className="text-base">{tf("isActive")}</FormLabel>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
            </FormItem>
          )}
        />
        {form.formState.errors.root?.serverError && (
          <p className="text-sm text-destructive" aria-live="polite">
            {form.formState.errors.root.serverError.message}
          </p>
        )}
        {initialData?.converted_at ? (
          <div className="rounded-md border p-3 bg-muted text-sm text-muted-foreground">
            {tf(initialData.converted_contact_id ? "convertedToAccountAndContact" : "convertedToAccount", {
              date: format(new Date(initialData.converted_at), "PPP", { locale: dateFnsLocale(locale) }),
            })}
          </div>
        ) : (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="outline" disabled={converting}>
                {tf("convertButton")}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{tf("convertTitle")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {tf("convertDescription", {
                    account: initialData?.company || initialData?.last_name,
                    contact: [initialData?.first_name, initialData?.last_name].filter(Boolean).join(" "),
                  })}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{c("cancel")}</AlertDialogCancel>
                <AlertDialogAction onClick={handleConvert} disabled={converting}>
                  {converting ? tf("converting") : tf("convert")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
        <Button disabled={form.formState.isSubmitting} type="submit" className="w-full">
          {form.formState.isSubmitting ? (
            <span className="flex items-center animate-pulse">{c("savingData")}</span>
          ) : (
            tf("update")
          )}
        </Button>
      </form>
    </Form>
  );
}
