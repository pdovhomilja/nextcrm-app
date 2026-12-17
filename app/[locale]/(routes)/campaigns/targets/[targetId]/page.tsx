import { getTranslations } from "next-intl/server";
import Container from "@/app/[locale]/(routes)/components/ui/Container";
import { BasicView } from "./components/BasicView";
import { getTarget } from "@/actions/crm/get-target";
import { getArchivedTarget } from "@/actions/crm/get-archived-target";
import { restoreTarget } from "@/actions/crm/targets/restore-target";
import { ArchivedRecordView } from "@/components/crm/archived-record/ArchivedRecordView";

const TargetViewPage = async (props: any) => {
  const params = await props.params;
  const t = await getTranslations("CampaignsPage");
  const tTable = await getTranslations("DataTable");
  const { targetId } = params;
  const target: any = await getTarget(targetId);

  if (!target) {
    // An archived target, for a user its restore allows; everyone else gets "not found".
    const archived = await getArchivedTarget(targetId);
    if (!archived) return <div>{tTable("errors.targetNotFound")}</div>;
    const record = archived.record;
    const name = [record.first_name, record.last_name].filter(Boolean).join(" ");
    return (
      <Container title={t("targetDetail.title", { name })} description={t("targetDetail.description")}>
        <ArchivedRecordView
          archived={archived}
          recordId={record.id}
          name={name}
          restore={restoreTarget}
          fields={[
            { label: t("targets.form.company"), value: record.company },
            { label: t("targets.form.position"), value: record.position },
            { label: t("targets.form.email"), value: record.email },
            { label: t("targets.form.mobilePhone"), value: record.mobile_phone },
            { label: t("targets.form.officePhone"), value: record.office_phone },
            { label: t("targets.form.companyWebsite"), value: record.company_website },
          ]}
        />
      </Container>
    );
  }

  return (
    <Container
      title={t("targetDetail.title", { name: `${target?.first_name || ""} ${target?.last_name}` })}
      description={t("targetDetail.description")}
    >
      <div className="space-y-5">
        <BasicView data={target} />
      </div>
    </Container>
  );
};

export default TargetViewPage;
