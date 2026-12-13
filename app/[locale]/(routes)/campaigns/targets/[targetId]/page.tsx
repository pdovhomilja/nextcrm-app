import Container from "@/app/[locale]/(routes)/components/ui/Container";
import { BasicView } from "./components/BasicView";
import { getTarget } from "@/actions/crm/get-target";
import { getArchivedTarget } from "@/actions/crm/get-archived-target";
import { restoreTarget } from "@/actions/crm/targets/restore-target";
import { ArchivedRecordView } from "@/components/crm/archived-record/ArchivedRecordView";

const TargetViewPage = async (props: any) => {
  const params = await props.params;
  const { targetId } = params;
  const target: any = await getTarget(targetId);

  if (!target) {
    // An archived target, for a user its restore allows; everyone else gets "not found".
    const archived = await getArchivedTarget(targetId);
    if (!archived) return <div>Target not found</div>;
    const t = archived.record;
    const name = [t.first_name, t.last_name].filter(Boolean).join(" ");
    return (
      <Container title={`Target detail view: ${name}`} description="Everything you need to know about this target">
        <ArchivedRecordView
          archived={archived}
          recordId={t.id}
          name={name}
          restore={restoreTarget}
          fields={[
            { label: "Company", value: t.company },
            { label: "Position", value: t.position },
            { label: "Email", value: t.email },
            { label: "Mobile phone", value: t.mobile_phone },
            { label: "Office phone", value: t.office_phone },
            { label: "Company website", value: t.company_website },
          ]}
        />
      </Container>
    );
  }

  return (
    <Container
      title={`Target detail view: ${target?.first_name || ""} ${target?.last_name}`}
      description="Everything you need to know about this target"
    >
      <div className="space-y-5">
        <BasicView data={target} />
      </div>
    </Container>
  );
};

export default TargetViewPage;
