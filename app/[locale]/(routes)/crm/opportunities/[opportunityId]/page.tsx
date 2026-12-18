import Container from "@/app/[locale]/(routes)/components/ui/Container";
import React from "react";

import { BasicView } from "./components/BasicView";
import { FindSimilarButton } from "@/components/crm/find-similar-button";
import LineItemsSection from "./components/LineItemsSection";

import DocumentsView from "../../components/DocumentsView";
import ContactsView from "../../components/ContactsView";
import AccountsView from "../../components/AccountsView";

import { getAllCrmData } from "@/actions/crm/get-crm-data";
import { getOpportunity } from "@/actions/crm/get-opportunity";
import { getArchivedOpportunity } from "@/actions/crm/get-archived-opportunity";
import { restoreOpportunity } from "@/actions/crm/opportunities/restore-opportunity";
import { ArchivedRecordView } from "@/components/crm/archived-record/ArchivedRecordView";
import { getLocale, getTranslations } from "next-intl/server";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import { Decimal } from "@prisma/client/runtime/client";
import { getContactsByOpportunityId } from "@/actions/crm/get-contacts-by-opportunityId";
import { getDocumentsByOpportunityId } from "@/actions/documents/get-documents-by-opportunityId";
import { getAccountsByOpportunityId } from "@/actions/crm/get-accounts-by-opportunityId";
import { getProductsFull } from "@/actions/crm/products/get-products";
import { serializeDecimalsList } from "@/lib/serialize-decimals";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { HistoryTab } from "./components/HistoryTab";
import { ActivitiesSection } from "./components/ActivitiesSection";

const OpportunityView = async (
  props: {
    params: Promise<{ opportunityId: string }>;
  }
) => {
  const params = await props.params;

  const {
    opportunityId
  } = params;

  const t = await getTranslations("CrmOpportunityDetail");
  const td = await getTranslations("CrmDetail");
  const opportunity = await getOpportunity(opportunityId);
  // Before the other reads, which would query with an id that may not exist or be malformed.
  if (!opportunity) {
    // An archived opportunity, for a user its restore allows; everyone else gets "not found".
    const archived = await getArchivedOpportunity(opportunityId);
    if (!archived) return <div>{t("notFound")}</div>;
    const tf = await getTranslations("CrmOpportunityForm");
    const tc = await getTranslations("Common");
    const o = archived.record;
    const locale = intlLocale(appLocale(await getLocale()));
    const name = o.name ?? "";
    return (
      <Container title={t("pageTitle", { name })} description={t("pageDescription", { description: o.description ?? "" })}>
        <ArchivedRecordView
          archived={archived}
          recordId={o.id}
          name={name}
          restore={restoreOpportunity}
          fields={[
            { label: tf("assignedAccount"), value: o.assigned_account?.name },
            { label: tf("saleStage"), value: o.assigned_sales_stage?.name },
            { label: tf("budget"), value: formatCurrency(new Decimal(o.budget.toString()), o.currency || "EUR", locale) },
            { label: tf("expectedRevenue"), value: formatCurrency(new Decimal(o.expected_revenue.toString()), o.currency || "EUR", locale) },
            { label: tf("closeDate"), value: o.close_date?.toISOString().slice(0, 10) },
            { label: tf("nextStep"), value: o.next_step },
            { label: tc("assignedTo"), value: o.assigned_to_user?.name },
          ]}
        />
      </Container>
    );
  }

  const [crmData, accounts, contacts, documents, allProducts] =
    await Promise.all([
      getAllCrmData(),
      getAccountsByOpportunityId(opportunityId),
      getContactsByOpportunityId(opportunityId),
      getDocumentsByOpportunityId(opportunityId),
      getProductsFull(),
    ]);

  const activeProducts = allProducts
    .filter((p: any) => p.status === "ACTIVE")
    .map((p: any) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      unit_price: Number(p.unit_price),
    }));

  const serializedLineItems = opportunity.lineItems
    ? serializeDecimalsList(opportunity.lineItems as any[])
    : [];

  return (
    <Container
      title={t("pageTitle", { name: opportunity.name ?? "" })}
      description={t("pageDescription", { description: opportunity.description ?? "" })}
    >
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">{td("overview")}</TabsTrigger>
          <TabsTrigger value="history">{td("history")}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <div className="space-y-5">
            <BasicView data={opportunity as any} />
            <LineItemsSection
              opportunityId={opportunityId}
              lineItems={serializedLineItems}
              currency={(opportunity as any)?.currency || "EUR"}
              products={activeProducts}
            />
            <ActivitiesSection opportunityId={opportunityId} />
            <FindSimilarButton entityType="opportunity" recordId={opportunityId} />
            <AccountsView crmData={crmData} data={accounts} />
            <ContactsView crmData={crmData} data={contacts} />
            <DocumentsView data={documents} />
          </div>
        </TabsContent>
        <TabsContent value="history">
          <HistoryTab opportunityId={opportunityId} />
        </TabsContent>
      </Tabs>
    </Container>
  );
};

export default OpportunityView;
