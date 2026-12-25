"use client";

import { z } from "zod";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { UserSearchCombobox } from "@/components/ui/user-search-combobox";
import { getPriceListOptions } from "@/actions/crm/price-lists/queries";
import { createAccount } from "@/actions/crm/accounts/create-account";
import { getRegistryCountries, lookupCompany } from "@/actions/crm/accounts/lookup-company";
import { MAX_ANNUAL_REVENUE } from "@/lib/crm/accounts/types";
import { VatCheckButton } from "./VatCheckButton";
import { useSession } from "@/lib/auth-client";
import { isManagerOrAdmin, mapLegacyRole } from "@/lib/authz/roles";

// Sample values shown as placeholders; they are data, not text to translate.
const SAMPLE_NAME = "NextCRM Inc.";
const SAMPLE_VAT = "CZ1234567890";
const SAMPLE_STREET = "Švábova 772/18";
const SAMPLE_PARENT = "Tesla Inc.";

type Props = {
  industries: any[];
  onFinish: () => void;
};

export function NewAccountForm({ industries, onFinish }: Props) {
  const t = useTranslations("CrmAccountForm");
  const c = useTranslations("Common");
  const p = useTranslations("Plugins");
  const v = useTranslations("Validation");
  const locale = useLocale();
  const { data: session } = useSession();
  // The client session holds the stored role; legacy `member` means manager.
  const canPickPriceList = isManagerOrAdmin({ id: session?.user?.id ?? "", role: mapLegacyRole(session?.user?.role) });

  const formSchema = z.object({
    name: z.string().min(1, t("nameRequired")).max(100),
    office_phone: z.string().max(50).optional(),
    website: z.string().url(t("websiteInvalid")).optional().or(z.literal("")),
    fax: z.string().max(50).optional(),
    company_id: z.string().max(20).optional(),
    vat: z.string().max(20).optional(),
    email: z.string().email(t("emailInvalid")).optional().or(z.literal("")),
    billing_street: z.string().max(100).optional(),
    billing_postal_code: z.string().max(20).optional(),
    billing_city: z.string().max(100).optional(),
    billing_state: z.string().max(100).optional(),
    billing_country: z.string().max(100).optional(),
    shipping_street: z.string().max(100).optional(),
    shipping_postal_code: z.string().max(20).optional(),
    shipping_city: z.string().max(100).optional(),
    shipping_state: z.string().max(100).optional(),
    shipping_country: z.string().max(100).optional(),
    description: z.string().max(1000).optional(),
    assigned_to: z.string().optional(),
    status: z.string().optional(),
    annual_revenue: z.string().max(MAX_ANNUAL_REVENUE, v("tooLong", { n: MAX_ANNUAL_REVENUE })).optional(),
    member_of: z.string().max(100).optional(),
    industry: z.string().optional(),
    pricelist_id: z.string().optional(),
  });

  type NewAccountFormValues = z.infer<typeof formSchema>;

  const [priceLists, setPriceLists] = useState<{ id: string; name: string; currency: string }[]>([]);
  useEffect(() => {
    let alive = true;
    // Refused for partners (list prices are not theirs to see): the picker stays empty.
    getPriceListOptions().then((l) => { if (alive) setPriceLists(l); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const form = useForm<NewAccountFormValues>({
    resolver: zodResolver(formSchema),
    mode: "onBlur",
  });

  const [registryCountries, setRegistryCountries] = useState<string[]>([]);
  const [registryCountry, setRegistryCountry] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  useEffect(() => {
    getRegistryCountries().then((cs) => { setRegistryCountries(cs); setRegistryCountry(cs[0] ?? ""); }).catch(() => {});
  }, []);
  const loadFromRegistry = async () => {
    const number = form.getValues("company_id");
    if (!number || !registryCountry) return;
    setLookingUp(true);
    let res: Awaited<ReturnType<typeof lookupCompany>>;
    try {
      res = await lookupCompany(registryCountry, number);
    } catch {
      res = { error: p("registryNotFound") };
    } finally {
      setLookingUp(false);
    }
    if (res.error || !res.data) { toast.error(res.error ?? p("registryNotFound")); return; }
    const d = res.data;
    form.setValue("name", d.name, { shouldValidate: true });
    form.setValue("company_id", d.registrationNumber);
    if (d.vat) form.setValue("vat", d.vat);
    if (d.street) form.setValue("billing_street", d.street);
    if (d.city) form.setValue("billing_city", d.city);
    if (d.postalCode) form.setValue("billing_postal_code", d.postalCode);
    form.setValue("billing_country", new Intl.DisplayNames([locale], { type: "region" }).of(d.country) ?? d.country);
  };

  useEffect(() => {
    const uid = session?.user?.id;
    if (uid && !form.getValues("assigned_to")) form.setValue("assigned_to", uid);
  }, [session, form]);

  const onSubmit = async (data: NewAccountFormValues) => {
    const result = await createAccount(data);
    if (result?.error) {
      form.setError("root.serverError", { message: result.error });
    } else {
      toast.success(t("createSuccess"));
      form.reset();
      onFinish();
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="h-full px-4 md:px-10">
        <div className="w-full text-sm">
          <div className="pb-5 space-y-2">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t("accountName")} <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      disabled={form.formState.isSubmitting}
                      placeholder={SAMPLE_NAME}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="office_phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("officePhone")}</FormLabel>
                  <FormControl>
                    <Input
                      disabled={form.formState.isSubmitting}
                      placeholder="+420 ...."
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("email")}</FormLabel>
                  <FormControl>
                    <Input
                      disabled={form.formState.isSubmitting}
                      placeholder="account@domain.com"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="website"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("website")}</FormLabel>
                  <FormControl>
                    <Input
                      disabled={form.formState.isSubmitting}
                      placeholder="https://www.domain.com"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="company_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("accountId")}</FormLabel>
                  <FormControl>
                    <Input
                      disabled={form.formState.isSubmitting}
                      placeholder="1234567890"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {registryCountries.length > 0 && (
              <div className="flex items-center gap-2">
                <select aria-label={p("registryCountry")} className="border rounded-md h-9 px-2 bg-background" value={registryCountry}
                  onChange={(e) => setRegistryCountry(e.target.value)}>
                  {registryCountries.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <Button type="button" variant="outline" size="sm" disabled={lookingUp} onClick={loadFromRegistry}>
                  {p("loadFromRegistry")}
                </Button>
              </div>
            )}
            <FormField
              control={form.control}
              name="vat"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("vatNumber")}</FormLabel>
                  <FormControl>
                    <Input
                      disabled={form.formState.isSubmitting}
                      placeholder={SAMPLE_VAT}
                      {...field}
                    />
                  </FormControl>
                  <VatCheckButton vat={field.value} />
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-5">
            <div className="space-y-2">
              <FormField
                control={form.control}
                name="billing_street"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("billingStreet")}</FormLabel>
                    <FormControl>
                      <Input
                        disabled={form.formState.isSubmitting}
                        placeholder={SAMPLE_STREET}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="billing_postal_code"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("billingPostalCode")}</FormLabel>
                    <FormControl>
                      <Input
                        disabled={form.formState.isSubmitting}
                        placeholder="252 18"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="billing_city"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("billingCity")}</FormLabel>
                    <FormControl>
                      <Input
                        disabled={form.formState.isSubmitting}
                        placeholder={t("cityPlaceholder")}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="billing_state"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("billingState")}</FormLabel>
                    <FormControl>
                      <Input disabled={form.formState.isSubmitting} placeholder="" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="billing_country"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("billingCountry")}</FormLabel>
                    <FormControl>
                      <Input
                        disabled={form.formState.isSubmitting}
                        placeholder={t("countryPlaceholder")}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <div className="space-y-2">
              <FormField
                control={form.control}
                name="shipping_street"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("shippingStreet")}</FormLabel>
                    <FormControl>
                      <Input
                        disabled={form.formState.isSubmitting}
                        placeholder={SAMPLE_STREET}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="shipping_postal_code"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("shippingPostalCode")}</FormLabel>
                    <FormControl>
                      <Input
                        disabled={form.formState.isSubmitting}
                        placeholder="252 18"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="shipping_city"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("shippingCity")}</FormLabel>
                    <FormControl>
                      <Input
                        disabled={form.formState.isSubmitting}
                        placeholder={t("cityPlaceholder")}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="shipping_state"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("shippingState")}</FormLabel>
                    <FormControl>
                      <Input disabled={form.formState.isSubmitting} placeholder="" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="shipping_country"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("shippingCountry")}</FormLabel>
                    <FormControl>
                      <Input
                        disabled={form.formState.isSubmitting}
                        placeholder={t("countryPlaceholder")}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-5">
            <div className="space-y-2">
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{c("description")}</FormLabel>
                    <FormControl>
                      <Textarea
                        disabled={form.formState.isSubmitting}
                        placeholder={c("description")}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <div className="space-y-2">
              <FormField
                control={form.control}
                name="annual_revenue"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("annualRevenue")}</FormLabel>
                    <FormControl>
                      <Input
                        disabled={form.formState.isSubmitting}
                        placeholder="1.0000.000"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="member_of"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("isMemberOf")}</FormLabel>
                    <FormControl>
                      <Input
                        disabled={form.formState.isSubmitting}
                        placeholder={SAMPLE_PARENT}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="industry"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("industry")}</FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      defaultValue={field.value}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t("industryPlaceholder")} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent className="flex overflow-y-auto h-56">
                        {industries.map((industry) => (
                          <SelectItem key={industry.id} value={industry.id}>
                            {industry.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="pricelist_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("priceList")}</FormLabel>
                    <Select
                      onValueChange={(v) => field.onChange(v === "__none__" ? "" : v)}
                      value={field.value || "__none__"}
                      // Only an admin/manager picks the price list (the server enforces it too).
                      disabled={!canPickPriceList}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="__none__">{t("noPriceList")}</SelectItem>
                        {priceLists.map((l) => (
                          <SelectItem key={l.id} value={l.id}>
                            {l.name} ({l.currency})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="assigned_to"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{c("assignedTo")}</FormLabel>
                    <FormControl>
                      <UserSearchCombobox
                        value={field.value ?? ""}
                        onChange={field.onChange}
                        placeholder={c("selectUser")}
                        disabled={form.formState.isSubmitting}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </div>
        </div>
        <div className="grid gap-2 py-5">
          {form.formState.errors.root?.serverError && (
            <p className="text-sm text-destructive" aria-live="polite">
              {form.formState.errors.root.serverError.message}
            </p>
          )}
          <Button disabled={form.formState.isSubmitting} type="submit" data-testid="account-submit-btn">
            {form.formState.isSubmitting ? (
              <span className="flex items-center animate-pulse">{c("savingData")}</span>
            ) : (
              t("createButton")
            )}
          </Button>
        </div>
      </form>
    </Form>
  );
}
