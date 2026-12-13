import { redirect } from "next/navigation";
import Container from "../../components/ui/Container";
import {
  requireRole,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { getPendingApprovals } from "@/actions/crm/opportunities/get-pending-approvals";
import ApprovalsTable from "./components/ApprovalsTable";
import { OrderApprovals } from "./components/OrderApprovals";
import { getTranslations } from "next-intl/server";

const ApprovalsPage = async () => {
  const t = await getTranslations("CrmPage.approvals");
  try {
    await requireRole(["manager", "admin"]);
  } catch (e) {
    if (e instanceof AuthenticationError) redirect("/sign-in");
    if (e instanceof AuthorizationError) redirect("/");
    throw e;
  }
  const pending = await getPendingApprovals();
  const rows = Array.isArray(pending) ? pending : [];
  return (
    <Container
      title={t("title")}
      description={t("description")}
    >
      <>
        <ApprovalsTable rows={rows} />
        <OrderApprovals />
      </>
    </Container>
  );
};

export default ApprovalsPage;
