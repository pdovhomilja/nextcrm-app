import Container from "@/app/[locale]/(routes)/components/ui/Container";
import { BasicView } from "./components/BasicView";
import { getTargetList } from "@/actions/crm/get-target-list";
import { getArchivedTargetList } from "@/actions/crm/get-archived-target-list";
import { restoreTargetList } from "@/actions/crm/target-lists/restore-target-list";
import { ArchivedRecordView } from "@/components/crm/archived-record/ArchivedRecordView";

const TargetListViewPage = async (props: any) => {
  const params = await props.params;
  const { targetListId } = params;
  const targetList: any = await getTargetList(targetListId);

  if (!targetList) {
    // An archived target list, for a user its restore allows; everyone else gets "not found".
    const archived = await getArchivedTargetList(targetListId);
    if (!archived) return <div>Target list not found</div>;
    const l = archived.record;
    return (
      <Container title={`Target List: ${l.name}`} description="View and manage targets in this list">
        <ArchivedRecordView
          archived={archived}
          recordId={l.id}
          name={l.name}
          restore={restoreTargetList}
          fields={[{ label: "Description", value: l.description }]}
        />
      </Container>
    );
  }

  return (
    <Container
      title={`Target List: ${targetList?.name}`}
      description="View and manage targets in this list"
    >
      <div className="space-y-5">
        <BasicView data={targetList} />
      </div>
    </Container>
  );
};

export default TargetListViewPage;
