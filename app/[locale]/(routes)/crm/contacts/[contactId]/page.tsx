import Container from "@/app/[locale]/(routes)/components/ui/Container";

import { BasicView } from "./components/BasicView";
import { FindSimilarButton } from "@/components/crm/find-similar-button";

import { getContact } from "@/actions/crm/get-contact";
import { getArchivedContact } from "@/actions/crm/get-archived-contact";
import { restoreContact } from "@/actions/crm/contacts/restore-contact";
import { ArchivedRecordView } from "@/components/crm/archived-record/ArchivedRecordView";
import { getTranslations } from "next-intl/server";
import { getOpportunitiesFullByContactId } from "@/actions/crm/get-opportunities-with-includes-by-contactId";
import { getAllCrmData } from "@/actions/crm/get-crm-data";
import { getDocumentsByContactId } from "@/actions/documents/get-documents-by-contactId";
import { getAccountsByContactId } from "@/actions/crm/get-accounts-by-contactId";

import AccountsView from "../../components/AccountsView";
import OpportunitiesView from "../../components/OpportunitiesView";
import DocumentsView from "../../components/DocumentsView";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { HistoryTab } from "./components/HistoryTab";
import { ActivitiesSection } from "./components/ActivitiesSection";

const ContactViewPage = async (props: any) => {
  const params = await props.params;
  const { contactId } = params;
  const contact: any = await getContact(contactId);
  // Before the other reads, which would query with an id that may not exist or be malformed.
  if (!contact) {
    // An archived contact, for a user its restore allows; everyone else gets "not found".
    const archived = await getArchivedContact(contactId);
    if (!archived) return <div>Contact not found</div>;
    const tf = await getTranslations("CrmContactForm");
    const tc = await getTranslations("Common");
    const c = archived.record;
    const name = [c.first_name, c.last_name].filter(Boolean).join(" ");
    return (
      <Container title={`Contact detail view: ${name}`} description={"Everything you need to know about sales potential"}>
        <ArchivedRecordView
          archived={archived}
          recordId={c.id}
          name={name}
          restore={restoreContact}
          fields={[
            { label: tf("email"), value: c.email },
            { label: tf("mobilePhone"), value: c.mobile_phone },
            { label: tf("officePhone"), value: c.office_phone },
            { label: tf("position"), value: c.position },
            { label: tf("assignAccount"), value: c.assigned_accounts?.name },
            { label: tc("assignedTo"), value: c.assigned_to_user?.name },
          ]}
        />
      </Container>
    );
  }
  const opportunities: any = await getOpportunitiesFullByContactId(contactId);
  const documents = await getDocumentsByContactId(contactId);
  const accounts = await getAccountsByContactId(contactId);
  const crmData = await getAllCrmData();

  //  console.log(accounts, "accounts");

  return (
    <Container
      title={`Contact detail view: ${contact?.first_name} ${contact?.last_name}`}
      description={"Everything you need to know about sales potential"}
    >
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <div className="space-y-5">
            <BasicView data={contact} />
            <ActivitiesSection contactId={contact.id} />
            <FindSimilarButton entityType="contact" recordId={contactId} />
            <AccountsView data={accounts} crmData={crmData} />
            <OpportunitiesView data={opportunities} crmData={crmData} />
            <DocumentsView data={documents} />
          </div>
        </TabsContent>
        <TabsContent value="history">
          <HistoryTab contactId={contactId} />
        </TabsContent>
      </Tabs>
    </Container>
  );
};

export default ContactViewPage;
