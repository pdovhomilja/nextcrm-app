/**
 * The archived-record page's guard (getArchived<Type> for every soft-deletable type): a
 * user the record's restore allows gets the archived record with who archived it and
 * when; everyone else gets null, so the page renders the same "not found" as for a
 * missing id. DB-backed: CI runs it in the integration job.
 *
 * Fixture: plain users `rep` (owns the records) and `other`, a manager `boss`, an
 * `admin`, and a `partner` who is the partner of rep's account (and so of its
 * contact, lead and opportunity). Each kind has an archived record of rep's (archived
 * by boss), one with no deletedBy, and a live one. Products are a catalog: restore is a
 * manager's or an admin's, and an external product is never restored. A target list
 * in a scheduled campaign is restored only by a manager or an admin (the campaign
 * lock). The session is mocked; the role comes from the DB.
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) => (key: string) => `${namespace}.${key}`,
  getLocale: async () => "en",
  getFormatter: async () => ({ dateTime: (d: Date) => d.toISOString() }),
}));
jest.mock("@/lib/auth-client", () => ({}));
// The pages are rendered one level deep (their JSX, not their children) to check which view they return.
(global as unknown as { React: unknown }).React = jest.requireActual("react");

import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { getSession } from "@/lib/auth-server";
import { getArchivedAccount } from "@/actions/crm/get-archived-account";
import { getArchivedContact } from "@/actions/crm/get-archived-contact";
import { getAccount } from "@/actions/crm/get-account";
import { getContact } from "@/actions/crm/get-contact";
import { restoreAccount } from "@/actions/crm/accounts/restore-account";
import { restoreContact } from "@/actions/crm/contacts/restore-contact";
import { getArchivedLead } from "@/actions/crm/get-archived-lead";
import { getArchivedOpportunity } from "@/actions/crm/get-archived-opportunity";
import { getArchivedContract } from "@/actions/crm/get-archived-contract";
import { getArchivedProduct } from "@/actions/crm/products/get-archived-product";
import { getArchivedTarget } from "@/actions/crm/get-archived-target";
import { getArchivedTargetList } from "@/actions/crm/get-archived-target-list";
import { getLead } from "@/actions/crm/get-lead";
import { getOpportunity } from "@/actions/crm/get-opportunity";
import { getContract } from "@/actions/crm/get-contract";
import { getProduct } from "@/actions/crm/products/get-product";
import { getTarget } from "@/actions/crm/get-target";
import { getTargetList } from "@/actions/crm/get-target-list";
import { restoreLead } from "@/actions/crm/leads/restore-lead";
import { restoreOpportunity } from "@/actions/crm/opportunities/restore-opportunity";
import { restoreContract } from "@/actions/crm/contracts/restore-contract";
import { restoreProduct } from "@/actions/crm/products/restore-product";
import { restoreTarget } from "@/actions/crm/targets/restore-target";
import { restoreTargetList } from "@/actions/crm/target-lists/restore-target-list";
import { ArchivedRecordView } from "@/components/crm/archived-record/ArchivedRecordView";
import LeadDetailPage from "@/app/[locale]/(routes)/crm/leads/[leadId]/page";
import OpportunityView from "@/app/[locale]/(routes)/crm/opportunities/[opportunityId]/page";
import ContractPage from "@/app/[locale]/(routes)/crm/contracts/[contractId]/page";
import ProductPage from "@/app/[locale]/(routes)/crm/products/[productId]/page";
import TargetViewPage from "@/app/[locale]/(routes)/campaigns/targets/[targetId]/page";
import TargetListViewPage from "@/app/[locale]/(routes)/campaigns/target-lists/[targetListId]/page";

const tag = randomUUID().slice(0, 8);
const ROLES = { rep: "user", other: "user", boss: "manager", admin: "admin", partner: "partner" } as const;
type Who = keyof typeof ROLES;
const U = Object.fromEntries(Object.keys(ROLES).map((k) => [k, randomUUID()])) as Record<Who, string>;
const ACC = { archived: randomUUID(), noDeleter: randomUUID(), live: randomUUID(), restore: randomUUID() };
const CON = { archived: randomUUID(), noDeleter: randomUUID(), live: randomUUID(), restore: randomUUID() };
const ids4 = () => ({ archived: randomUUID(), noDeleter: randomUUID(), live: randomUUID(), restore: randomUUID() });
const LEAD = ids4();
const OPP = ids4();
const CTR = ids4();
const TGT = ids4();
const TL = { ...ids4(), locked: randomUUID() };
const PRD = { ...ids4(), external: randomUUID() };
const CAMPAIGN = randomUUID();
const DELETED_AT = new Date("2026-12-01T10:00:00Z");

const as = (who: Who) => (getSession as jest.Mock).mockResolvedValue({ user: { id: U[who] } });

beforeAll(async () => {
  await prismadb.users.createMany({
    data: (Object.keys(ROLES) as Who[]).map((k) => ({
      id: U[k], email: `${k}-${tag}@archived.test`, name: `${k}-${tag}`, role: ROLES[k], userStatus: "ACTIVE",
    })),
  });
  const owned = { assigned_to: U.rep, createdBy: U.rep };
  const archived = (deletedBy: string | null) => ({ deletedAt: DELETED_AT, deletedBy });
  await prismadb.crm_Accounts.createMany({
    data: [
      { id: ACC.archived, v: 0, name: `arch-${tag}`, email: `arch-${tag}@acme.test`, partnerUserId: U.partner, ...owned, ...archived(U.boss) },
      { id: ACC.noDeleter, v: 0, name: `nodel-${tag}`, ...owned, ...archived(null) },
      { id: ACC.live, v: 0, name: `live-${tag}`, partnerUserId: U.partner, ...owned },
      { id: ACC.restore, v: 0, name: `rest-${tag}`, ...owned, ...archived(U.rep) },
    ],
  });
  await prismadb.crm_Contacts.createMany({
    data: [
      { id: CON.archived, last_name: `arch-${tag}`, accountsIDs: ACC.live, ...owned, ...archived(U.boss) },
      { id: CON.noDeleter, last_name: `nodel-${tag}`, ...owned, ...archived(null) },
      { id: CON.live, last_name: `live-${tag}`, accountsIDs: ACC.live, ...owned },
      { id: CON.restore, last_name: `rest-${tag}`, ...owned, ...archived(U.rep) },
    ],
  });
  // Leads and opportunities on rep's live account, so its partner reads the live ones.
  await prismadb.crm_Leads.createMany({
    data: [
      { id: LEAD.archived, lastName: `arch-${tag}`, accountsIDs: ACC.live, ...owned, ...archived(U.boss) },
      { id: LEAD.noDeleter, lastName: `nodel-${tag}`, ...owned, ...archived(null) },
      { id: LEAD.live, lastName: `live-${tag}`, accountsIDs: ACC.live, ...owned },
      { id: LEAD.restore, lastName: `rest-${tag}`, ...owned, ...archived(U.rep) },
    ],
  });
  await prismadb.crm_Opportunities.createMany({
    data: [
      { id: OPP.archived, name: `arch-${tag}`, account: ACC.live, ...owned, ...archived(U.boss) },
      { id: OPP.noDeleter, name: `nodel-${tag}`, ...owned, ...archived(null) },
      { id: OPP.live, name: `live-${tag}`, account: ACC.live, ...owned },
      { id: OPP.restore, name: `rest-${tag}`, ...owned, ...archived(U.rep) },
    ],
  });
  await prismadb.crm_Contracts.createMany({
    data: [
      { id: CTR.archived, v: 0, title: `arch-${tag}`, value: 100, ...owned, ...archived(U.boss) },
      { id: CTR.noDeleter, v: 0, title: `nodel-${tag}`, value: 100, ...owned, ...archived(null) },
      { id: CTR.live, v: 0, title: `live-${tag}`, value: 100, ...owned },
      { id: CTR.restore, v: 0, title: `rest-${tag}`, value: 100, ...owned, ...archived(U.rep) },
    ],
  });
  await prismadb.crm_Targets.createMany({
    data: [
      { id: TGT.archived, last_name: `arch-${tag}`, created_by: U.rep, ...archived(U.boss) },
      { id: TGT.noDeleter, last_name: `nodel-${tag}`, created_by: U.rep, ...archived(null) },
      { id: TGT.live, last_name: `live-${tag}`, created_by: U.rep },
      { id: TGT.restore, last_name: `rest-${tag}`, created_by: U.rep, ...archived(U.rep) },
    ],
  });
  await prismadb.crm_TargetLists.createMany({
    data: [
      { id: TL.archived, name: `arch-${tag}`, created_by: U.rep, ...archived(U.boss) },
      { id: TL.noDeleter, name: `nodel-${tag}`, created_by: U.rep, ...archived(null) },
      { id: TL.live, name: `live-${tag}`, created_by: U.rep },
      { id: TL.restore, name: `rest-${tag}`, created_by: U.rep, ...archived(U.rep) },
      { id: TL.locked, name: `locked-${tag}`, created_by: U.rep, ...archived(U.boss) },
    ],
  });
  await prismadb.crm_campaigns.create({
    data: { id: CAMPAIGN, v: 0, name: `sched-${tag}`, status: "scheduled", created_by: U.boss },
  });
  await prismadb.campaignToTargetLists.create({ data: { campaign_id: CAMPAIGN, target_list_id: TL.locked } });
  const product = (id: string, name: string) => ({
    id, name: `${name}-${tag}`, type: "PRODUCT" as const, unit_price: 10, currency: "EUR", createdBy: U.rep,
  });
  await prismadb.crm_Products.createMany({
    data: [
      { ...product(PRD.archived, "arch"), ...archived(U.boss) },
      { ...product(PRD.noDeleter, "nodel"), ...archived(null) },
      product(PRD.live, "live"),
      { ...product(PRD.restore, "rest"), ...archived(U.rep) },
      { ...product(PRD.external, "ext"), source: "EXTERNAL" as const, externalRef: `ext-${tag}`, ...archived(U.boss) },
    ],
  });
});

afterAll(async () => {
  const ids = [ACC, CON, LEAD, OPP, CTR, TGT, TL, PRD].flatMap((x) => Object.values(x));
  await prismadb.crm_AuditLog.deleteMany({ where: { entityId: { in: ids } } });
  await prismadb.crm_campaigns.deleteMany({ where: { id: CAMPAIGN } });
  await prismadb.crm_TargetLists.deleteMany({ where: { id: { in: Object.values(TL) } } });
  await prismadb.crm_Targets.deleteMany({ where: { id: { in: Object.values(TGT) } } });
  await prismadb.crm_Products.deleteMany({ where: { id: { in: Object.values(PRD) } } });
  await prismadb.crm_Contracts.deleteMany({ where: { id: { in: Object.values(CTR) } } });
  await prismadb.crm_Opportunities.deleteMany({ where: { id: { in: Object.values(OPP) } } });
  await prismadb.crm_Leads.deleteMany({ where: { id: { in: Object.values(LEAD) } } });
  await prismadb.crm_Contacts.deleteMany({ where: { id: { in: Object.values(CON) } } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: { in: Object.values(ACC) } } });
  await prismadb.users.deleteMany({ where: { id: { in: Object.values(U) } } });
  await prismadb.$disconnect();
});

const KINDS = [
  ["account", getArchivedAccount, getAccount, restoreAccount, ACC, "crm_Accounts"],
  ["contact", getArchivedContact, getContact, restoreContact, CON, "crm_Contacts"],
] as const;

describe.each(KINDS)("archived %s page", (entityType, getArchived, getLive, restore, IDS, model) => {
  it.each(["rep", "boss", "admin"] as const)("%s (the restore allows) sees it, with who archived it and when", async (who) => {
    as(who);
    const found = await getArchived(IDS.archived);
    expect(found).not.toBeNull();
    expect(found!.record.id).toBe(IDS.archived);
    expect(found!.archivedAt.toISOString()).toBe(DELETED_AT.toISOString());
    expect(found!.archivedBy).toBe(`boss-${tag}`);
  });

  it("a user on someone else's record is refused: null, as for a missing id", async () => {
    as("other");
    expect(await getArchived(IDS.archived)).toBeNull();
  });

  it("a partner is refused, even on their own partner account's record", async () => {
    as("partner");
    expect(await getArchived(IDS.archived)).toBeNull();
    // The same partner reads the live record on that account: partners never restore, so the archived reader
    // does not admit them (no partner opt-in) and they get "not found".
    expect(await getLive(IDS.live)).not.toBeNull();
  });

  it("a live record is not shown as archived", async () => {
    as("admin");
    expect(await getArchived(IDS.live)).toBeNull();
  });

  it("a missing id is null", async () => {
    as("admin");
    expect(await getArchived(randomUUID())).toBeNull();
  });

  it("no session is null", async () => {
    (getSession as jest.Mock).mockResolvedValue(null);
    expect(await getArchived(IDS.archived)).toBeNull();
  });

  it("an unknown archiver reads as null, the record still shown", async () => {
    as("rep");
    const found = await getArchived(IDS.noDeleter);
    expect(found?.record.id).toBe(IDS.noDeleter);
    expect(found?.archivedBy).toBeNull();
  });

  it("Restore (the existing action) brings it back with its audit row; the page then shows the live record", async () => {
    as("rep");
    expect(await getArchived(IDS.restore)).not.toBeNull();
    expect(await restore(IDS.restore)).toEqual({ success: true });
    const row = await (prismadb as unknown as Record<string, { findUnique: (a: unknown) => Promise<{ deletedAt: Date | null }> }>)[model]
      .findUnique({ where: { id: IDS.restore } });
    expect(row.deletedAt).toBeNull();
    const audit = await prismadb.crm_AuditLog.findMany({ where: { entityId: IDS.restore, action: "restored" } });
    expect(audit).toEqual([expect.objectContaining({ entityType, userId: U.rep })]);
    expect(await getArchived(IDS.restore)).toBeNull();
    expect(await getLive(IDS.restore)).not.toBeNull();
  });
});

type Model = Record<string, { findUnique: (a: unknown) => Promise<{ deletedAt: Date | null }> }>;
type Rendered = { type: unknown; props: { children: unknown } };
type View = Rendered & { props: { recordId: string; restore: unknown } };
type Page = (props: { params: Promise<Record<string, string>> }) => Promise<unknown>;
const MALFORMED = "not-a-uuid";

// Record-scoped types: the restore is the delete's write check on the deleted row (the owner, a manager or an
// admin); partners never restore.
const SCOPED = [
  ["lead", getArchivedLead, getLead, restoreLead, LEAD, "crm_Leads", LeadDetailPage, "leadId", "CrmLeadDetail.notFound"],
  ["opportunity", getArchivedOpportunity, getOpportunity, restoreOpportunity, OPP, "crm_Opportunities", OpportunityView, "opportunityId", "CrmOpportunityDetail.notFound"],
  ["contract", getArchivedContract, getContract, restoreContract, CTR, "crm_Contracts", ContractPage, "contractId", "CrmContractDetail.notFound"],
  ["target", getArchivedTarget, getTarget, restoreTarget, TGT, "crm_Targets", TargetViewPage, "targetId", "CampaignsPage.targetDetail.notFound"],
  ["target_list", getArchivedTargetList, getTargetList, restoreTargetList, TL, "crm_TargetLists", TargetListViewPage, "targetListId", "CampaignsPage.targetLists.notFound"],
] as const;

describe.each(SCOPED)("archived %s page", (entityType, getArchived, getLive, restore, IDS, model, page, param, notFound) => {
  const open = async (id: string) => (await (page as unknown as Page)({ params: Promise.resolve({ [param]: id }) })) as Rendered;

  it.each(["rep", "boss", "admin"] as const)("%s (the restore allows) sees it, with who archived it and when", async (who) => {
    as(who);
    const found = await getArchived(IDS.archived);
    expect(found).not.toBeNull();
    expect(found!.record.id).toBe(IDS.archived);
    expect(found!.archivedAt.toISOString()).toBe(DELETED_AT.toISOString());
    expect(found!.archivedBy).toBe(`boss-${tag}`);
  });

  it.each(["other", "partner"] as const)("%s (the restore refuses) gets null, as for a missing id", async (who) => {
    as(who);
    expect(await getArchived(IDS.archived)).toBeNull();
  });

  it("the live reader does not show an archived record as live", async () => {
    as("admin");
    expect(await getLive(IDS.archived)).toBeNull();
  });

  it("a live record is not shown as archived", async () => {
    as("admin");
    expect(await getArchived(IDS.live)).toBeNull();
  });

  it("a missing id, a malformed id and no session are null", async () => {
    as("admin");
    expect(await getArchived(randomUUID())).toBeNull();
    expect(await getArchived(MALFORMED)).toBeNull();
    (getSession as jest.Mock).mockResolvedValue(null);
    expect(await getArchived(IDS.archived)).toBeNull();
  });

  it("an unknown archiver reads as null, the record still shown", async () => {
    as("rep");
    const found = await getArchived(IDS.noDeleter);
    expect(found?.record.id).toBe(IDS.noDeleter);
    expect(found?.archivedBy).toBeNull();
  });

  it("the page shows the archived view to the owner, and not found to a refused user or a malformed id", async () => {
    as("rep");
    const view = (await open(IDS.archived)).props.children as View;
    expect(view.type).toBe(ArchivedRecordView);
    expect(view.props.recordId).toBe(IDS.archived);
    expect(view.props.restore).toBe(restore);
    as("other");
    expect((await open(IDS.archived)).props.children).toBe(notFound);
    as("admin");
    expect((await open(MALFORMED)).props.children).toBe(notFound);
  });

  it("Restore (the existing action) brings it back with its audit row; the page then shows the live record", async () => {
    as("rep");
    expect(await getArchived(IDS.restore)).not.toBeNull();
    expect(await restore(IDS.restore)).toEqual({ success: true });
    const row = await (prismadb as unknown as Model)[model].findUnique({ where: { id: IDS.restore } });
    expect(row.deletedAt).toBeNull();
    const audit = await prismadb.crm_AuditLog.findMany({ where: { entityId: IDS.restore, action: "restored" } });
    expect(audit).toEqual([expect.objectContaining({ entityType, userId: U.rep })]);
    expect(await getArchived(IDS.restore)).toBeNull();
    expect(await getLive(IDS.restore)).not.toBeNull();
  });
});

describe("archived target list in a scheduled campaign", () => {
  it("only a manager or an admin sees it, as only they may restore it (the campaign lock)", async () => {
    as("rep");
    expect(await getArchivedTargetList(TL.locked)).toBeNull();
    as("boss");
    expect((await getArchivedTargetList(TL.locked))?.record.id).toBe(TL.locked);
    as("admin");
    expect((await getArchivedTargetList(TL.locked))?.record.id).toBe(TL.locked);
  });
});

describe("archived product page", () => {
  const open = async (id: string) => (await ProductPage({ params: Promise.resolve({ productId: id }) })) as Rendered;

  it.each(["boss", "admin"] as const)("%s (a manager or admin, who restoreProduct allows) sees it", async (who) => {
    as(who);
    const found = await getArchivedProduct(PRD.archived);
    expect(found?.record.id).toBe(PRD.archived);
    expect(found?.archivedAt.toISOString()).toBe(DELETED_AT.toISOString());
    expect(found?.archivedBy).toBe(`boss-${tag}`);
  });

  it.each(["rep", "other", "partner"] as const)("%s (not a manager or admin) gets null, even for a product they created", async (who) => {
    as(who);
    expect(await getArchivedProduct(PRD.archived)).toBeNull();
  });

  it("an archived external product is null even for an admin: restoreProduct refuses it", async () => {
    as("admin");
    expect(await getArchivedProduct(PRD.external)).toBeNull();
  });

  it("the live reader does not show an archived product as live", async () => {
    as("admin");
    expect(await getProduct(PRD.archived)).toBeNull();
    expect(await getProduct(PRD.live)).not.toBeNull();
  });

  it("a live product, a missing id and a malformed id are null", async () => {
    as("admin");
    expect(await getArchivedProduct(PRD.live)).toBeNull();
    expect(await getArchivedProduct(randomUUID())).toBeNull();
    expect(await getArchivedProduct(MALFORMED)).toBeNull();
  });

  it("an unknown archiver reads as null, the product still shown", async () => {
    as("boss");
    const found = await getArchivedProduct(PRD.noDeleter);
    expect(found?.record.id).toBe(PRD.noDeleter);
    expect(found?.archivedBy).toBeNull();
  });

  it("the page shows the archived view to a manager, and not found to a user or a malformed id", async () => {
    as("boss");
    const view = (await open(PRD.archived)).props.children as View;
    expect(view.type).toBe(ArchivedRecordView);
    expect(view.props.recordId).toBe(PRD.archived);
    expect(view.props.restore).toBe(restoreProduct);
    as("rep");
    expect((await open(PRD.archived)).props.children).toBe("CrmProductDetail.notFound");
    as("admin");
    expect((await open(MALFORMED)).props.children).toBe("CrmProductDetail.notFound");
  });

  it("Restore (the existing action) brings it back with its audit row; the page then shows the live product", async () => {
    as("boss");
    expect(await restoreProduct(PRD.restore)).toEqual({ success: true });
    const row = await prismadb.crm_Products.findUnique({ where: { id: PRD.restore } });
    expect(row?.deletedAt).toBeNull();
    const audit = await prismadb.crm_AuditLog.findMany({ where: { entityId: PRD.restore, action: "restored" } });
    expect(audit).toEqual([expect.objectContaining({ entityType: "product", userId: U.boss })]);
    expect(await getArchivedProduct(PRD.restore)).toBeNull();
    expect(await getProduct(PRD.restore)).not.toBeNull();
  });
});
