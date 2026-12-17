import { getLead } from "@/actions/crm/get-lead";
import { getArchivedLead } from "@/actions/crm/get-archived-lead";
import { restoreLead } from "@/actions/crm/leads/restore-lead";
import { ArchivedRecordView } from "@/components/crm/archived-record/ArchivedRecordView";
import { getTranslations } from "next-intl/server";
import Container from "@/app/[locale]/(routes)/components/ui/Container";
import React from "react";
import { BasicView } from "./components/BasicView";
import { FindSimilarButton } from "@/components/crm/find-similar-button";
import DocumentsView from "../../components/DocumentsView";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { HistoryTab } from "./components/HistoryTab";
import { ActivitiesSection } from "./components/ActivitiesSection";

interface LeadDetailPageProps {
  params: Promise<{
    leadId: string;
  }>;
}

const LeadDetailPage = async (props: LeadDetailPageProps) => {
  const params = await props.params;
  const { leadId } = params;
  const t = await getTranslations("CrmLeadDetail");
  const td = await getTranslations("CrmDetail");
  const lead: any = await getLead(leadId);

  if (!lead) {
    // An archived lead, for a user its restore allows; everyone else gets "not found".
    const archived = await getArchivedLead(leadId);
    if (!archived) return <div>{t("notFound")}</div>;
    const tf = await getTranslations("CrmLeadForm");
    const tc = await getTranslations("Common");
    const l = archived.record;
    const name = [l.firstName, l.lastName].filter(Boolean).join(" ");
    return (
      <Container title={t("pageTitle", { name })} description={td("pageDescription")}>
        <ArchivedRecordView
          archived={archived}
          recordId={l.id}
          name={name}
          restore={restoreLead}
          fields={[
            { label: tf("company"), value: l.company },
            { label: tf("jobTitle"), value: l.jobTitle },
            { label: tf("email"), value: l.email },
            { label: tf("phone"), value: l.phone },
            { label: tf("assignAccount"), value: l.assigned_accounts?.name },
            { label: tc("assignedTo"), value: l.assigned_to_user?.name },
            { label: tc("description"), value: l.description },
          ]}
        />
      </Container>
    );
  }

  return (
    <Container
      title={t("pageTitle", { name: [lead?.firstName, lead?.lastName].filter(Boolean).join(" ") })}
      description={td("pageDescription")}
    >
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">{td("overview")}</TabsTrigger>
          <TabsTrigger value="history">{td("history")}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <div className="space-y-5">
            <BasicView data={lead} />
            <ActivitiesSection leadId={lead.id} />
            <FindSimilarButton entityType="lead" recordId={leadId} />
            {/*         <DocumentsView data={lead?.documents} /> */}
          </div>
        </TabsContent>
        <TabsContent value="history">
          <HistoryTab leadId={leadId} />
        </TabsContent>
      </Tabs>
    </Container>
  );
};

export default LeadDetailPage;
