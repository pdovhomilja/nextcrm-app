import Container from "@/app/[locale]/(routes)/components/ui/Container";
import { BasicView } from "./components/BasicView";
import { getTargetList } from "@/actions/crm/get-target-list";
import { getTranslations } from "next-intl/server";
import { getArchivedTargetList } from "@/actions/crm/get-archived-target-list";
import { restoreTargetList } from "@/actions/crm/target-lists/restore-target-list";
import { ArchivedRecordView } from "@/components/crm/archived-record/ArchivedRecordView";

const TargetListViewPage = async (props: any) => {
  const params = await props.params;
  const t = await getTranslations("CampaignsPage.targetLists");
  const { targetListId } = params;
  const targetList: any = await getTargetList(targetListId);

  if (!targetList) {
    // An archived target list, for a user its restore allows; everyone else gets "not found".
    const archived = await getArchivedTargetList(targetListId);
    if (!archived) return <div>{t("notFound")}</div>;
    const l = archived.record;
    const tTable = await getTranslations("DataTable");
    return (
      <Container title={t("detailTitle", { name: l.name })} description={t("detailDescription")}>
        <ArchivedRecordView
          archived={archived}
          recordId={l.id}
          name={l.name}
          restore={restoreTargetList}
          fields={[{ label: tTable("columns.description"), value: l.description }]}
        />
      </Container>
    );
  }

  return (
    <Container
      title={t("detailTitle", { name: targetList.name })}
      description={t("detailDescription")}
    >
      <div className="space-y-5">
        <BasicView data={targetList} />
      </div>
    </Container>
  );
};

export default TargetListViewPage;
