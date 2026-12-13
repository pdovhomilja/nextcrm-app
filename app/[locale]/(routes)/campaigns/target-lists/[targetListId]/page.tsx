import Container from "@/app/[locale]/(routes)/components/ui/Container";
import { BasicView } from "./components/BasicView";
import { getTargetList } from "@/actions/crm/get-target-list";
import { getTranslations } from "next-intl/server";

const TargetListViewPage = async (props: any) => {
  const params = await props.params;
  const t = await getTranslations("CampaignsPage.targetLists");
  const { targetListId } = params;
  const targetList: any = await getTargetList(targetListId);

  if (!targetList) return <div>{t("notFound")}</div>;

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
