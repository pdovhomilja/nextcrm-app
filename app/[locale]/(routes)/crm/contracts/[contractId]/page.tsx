import Container from "@/app/[locale]/(routes)/components/ui/Container";
import { getContract } from "@/actions/crm/get-contract";
import { getArchivedContract } from "@/actions/crm/get-archived-contract";
import { restoreContract } from "@/actions/crm/contracts/restore-contract";
import { ArchivedRecordView } from "@/components/crm/archived-record/ArchivedRecordView";
import { getLocale, getTranslations } from "next-intl/server";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import { Decimal } from "@prisma/client/runtime/client";
import { getAllCrmData } from "@/actions/crm/get-crm-data";
import { getProductsFull } from "@/actions/crm/products/get-products";
import { serializeDecimalsList } from "@/lib/serialize-decimals";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { HistoryTab } from "./components/HistoryTab";
import { BasicView } from "./components/BasicView";
import { ActivitiesSection } from "./components/ActivitiesSection";
import LineItemsSection from "./components/LineItemsSection";

interface ContractDetailPageProps {
  params: Promise<{ contractId: string }>;
}

const ContractPage = async (props: ContractDetailPageProps) => {
  const params = await props.params;
  const { contractId } = params;
  const t = await getTranslations("CrmContractDetail");
  const td = await getTranslations("CrmDetail");
  const [contract, allProducts, crmData] = await Promise.all([
    getContract(contractId),
    getProductsFull(),
    getAllCrmData(),
  ]);

  if (!contract) {
    // An archived contract, for a user its restore allows; everyone else gets "not found".
    const archived = await getArchivedContract(contractId);
    if (!archived) return <div>{t("notFound")}</div>;
    const tf = await getTranslations("CrmContractForm");
    const tc = await getTranslations("Common");
    const c = archived.record;
    const locale = intlLocale(appLocale(await getLocale()));
    const tcs = await getTranslations("CrmPage");
    return (
      <Container title={t("pageTitle", { title: c.title })} description={t("pageDescription", { status: tcs(`contracts.status.${c.status}`) })}>
        <ArchivedRecordView
          archived={archived}
          recordId={c.id}
          name={c.title}
          restore={restoreContract}
          fields={[
            { label: tf("value"), value: formatCurrency(new Decimal(c.value.toString()), c.currency || "EUR", locale) },
            { label: tf("account"), value: c.assigned_account?.name },
            { label: tf("startDate"), value: c.startDate?.toISOString().slice(0, 10) },
            { label: tf("endDate"), value: c.endDate?.toISOString().slice(0, 10) },
            { label: tc("assignedTo"), value: c.assigned_to_user?.name },
            { label: tc("description"), value: c.description },
          ]}
        />
      </Container>
    );
  }

  const activeProducts = allProducts
    .filter((p: any) => p.status === "ACTIVE")
    .map((p: any) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      unit_price: Number(p.unit_price),
    }));

  const serializedLineItems = (contract as any)?.lineItems
    ? serializeDecimalsList((contract as any).lineItems as any[])
    : [];

  // Get opportunities linked to the same account
  const accountId = (contract as any)?.accountId;
  const opportunities = accountId
    ? crmData.opportunities
        .filter((o: any) => o.accountId === accountId)
        .map((o: any) => ({ id: o.id, name: o.name }))
    : [];

  return (
    <Container
      title={t("pageTitle", { title: contract.title })}
      description={t("pageDescription", { status: t(`status.${contract.status}`) })}
    >
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">{td("overview")}</TabsTrigger>
          <TabsTrigger value="history">{td("history")}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <div className="space-y-5">
            <BasicView data={contract} />
            <LineItemsSection
              contractId={contractId}
              lineItems={serializedLineItems}
              currency={(contract as any)?.currency || "EUR"}
              products={activeProducts}
              opportunities={opportunities}
            />
            <ActivitiesSection contractId={contractId} />
          </div>
        </TabsContent>
        <TabsContent value="history">
          <HistoryTab contractId={contractId} />
        </TabsContent>
      </Tabs>
    </Container>
  );
};

export default ContractPage;
