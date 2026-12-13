import { Suspense } from "react";

import CrmTableSkeleton from "@/components/skeletons/crm-table-skeleton";
import Container from "../../components/ui/Container";
import TargetsView from "./components/TargetsView";
import { getTargets } from "@/actions/crm/get-targets";
import { getTranslations } from "next-intl/server";

const TargetsPage = async () => {
  const t = await getTranslations("CampaignsPage.targets");
  const targets = await getTargets();
  return (
    <Container
      title={t("title")}
      description={t("description")}
    >
      <Suspense fallback={<CrmTableSkeleton />}>
        <TargetsView data={targets} />
      </Suspense>
    </Container>
  );
};

export default TargetsPage;
