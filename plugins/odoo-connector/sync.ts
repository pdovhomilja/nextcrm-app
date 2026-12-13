import type { M2O, OdooPartner } from "./map";
import { PARTNER_FIELDS, accountFields, changedFields, contactFields } from "./map";
import { matchAccount } from "./match";
import { OdooAuthError, jsonClient, type OdooClient } from "./odoo";
import { tell, type Ctx } from "./settings";
import { syncCatalog } from "./catalog";
import { syncOrderStatuses } from "./orders-status";
import { syncOrdersIn } from "./orders-in";
import { K, confirmedPair, partnerIdOf, type AccountLink, type CatalogCounts, type Conflict, type Proposal, type RunSummary } from "./store";

const PAGE = 100;
const OVERLAP_MS = 2 * 60_000;
const LOCK_MS = 10 * 60_000;
const SLACK_MS = 30_000;

type Counts = Pick<RunSummary, "created" | "updated" | "unchanged" | "skipped" | "conflicts" | "failed">;
const zero = (): Counts => ({ created: 0, updated: 0, unchanged: 0, skipped: 0, conflicts: 0, failed: 0 });

/** Odoo datetimes are UTC "YYYY-MM-DD HH:MM:SS". */
export const odooTime = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
const fromOdoo = (s: string) => new Date(`${s.replace(" ", "T")}Z`);

interface Run {
  ctx: Ctx;
  client: OdooClient;
  now: Date;
  dry: boolean;
  counts: Counts;
  fields: string[];
  countries: Map<number, string>;
  owners: Map<number, string | null>;
  started: number;
  done: Set<number>;
  /** CRM contacts that already belong to an Odoo person; read when first needed. */
  taken?: Set<string>;
  /** Link proposals this run added (managers are told once per run). */
  proposed: number;
  catalog?: CatalogCounts;
  orders?: { checked: number; moved: number; imported?: number };
}

const CUSTOMER = [["customer_rank", ">", 0], ["parent_id", "=", false]];

async function ownerFor(r: Run, user: M2O | undefined): Promise<string | null> {
  if (!user) return null;
  if (!r.owners.has(user[0])) {
    const [u] = await r.client.call<{ login?: string; email?: string | false }[]>("res.users", "read", { ids: [user[0]], fields: ["login", "email"] });
    const email = (typeof u?.email === "string" && u.email) || u?.login || null;
    // Not "equals": with mode insensitive it is an ILIKE, where _ and % are wildcards.
    const [row] = email ? await r.ctx.data.users.find({ where: { email: { in: [email], mode: "insensitive" }, userStatus: "ACTIVE" }, take: 1 }) : [];
    r.owners.set(user[0], row ? (row.id as string) : null);
  }
  return r.owners.get(user[0]) ?? null;
}

/** A confirmed pair can still be linked: the account is live and no other partner holds it (an account is never shared). */
async function linkable(ctx: Ctx, partnerId: number, accountId: string): Promise<boolean> {
  const acc = await ctx.data.accounts.get(accountId);
  const held = await ctx.store.get<{ partnerId: number }>(K.account(accountId));
  return !!acc && acc.deletedAt == null && (!held || held.partnerId === partnerId);
}

/** The account a manager confirmed for this partner, if it can still be linked. */
async function confirmedAccount(ctx: Ctx, partnerId: number): Promise<string | null> {
  for (const e of await ctx.store.list(K.confirmed(partnerId, ""))) {
    const { accountId } = confirmedPair(e.key);
    if (await linkable(ctx, partnerId, accountId)) return accountId;
  }
  return null;
}

async function syncCustomer(r: Run, p: OdooPartner): Promise<void> {
  const { ctx, dry } = r;
  const link = await ctx.store.get<{ accountId: string }>(K.partner(p.id));
  if (p.active === false || !p.customer_rank) {
    if (!dry) await ctx.store.delete(K.conflict(p.id));
    // A pair a manager confirmed is linked even when Odoo archived the customer (or dropped its rank) meanwhile.
    const accountId = link?.accountId ?? (dry ? null : await confirmedAccount(ctx, p.id));
    if (accountId && !dry) {
      if (!link) {
        await ctx.store.set(K.partner(p.id), { accountId });
        await ctx.store.delete(K.proposal(p.id));
      }
      const prev = await ctx.store.get<AccountLink>(K.account(accountId));
      await ctx.store.set(K.account(accountId), { partnerId: p.id, salesperson: prev?.salesperson ?? null, syncedAt: r.now.toISOString(), archived: p.active === false, notCustomer: !p.customer_rank, odooPriceList: prev?.odooPriceList ?? null } satisfies AccountLink);
    }
    r.counts.skipped++;
    return;
  }
  const fields = accountFields(p, (id) => r.countries.get(id) ?? null, ctx.settings.defaultCountry);
  let match = await matchAccount(ctx, p.id, fields);
  if (match.kind === "conflict") {
    r.counts.conflicts++;
    if (dry) ctx.log.info("Dry run: would conflict", { partnerId: p.id, reason: match.reason, candidates: match.candidates });
    else {
      await ctx.store.set(K.conflict(p.id), { partnerId: p.id, name: fields.name, reason: match.reason, candidates: match.candidates, foundAt: r.now.toISOString() } satisfies Conflict);
      await ctx.store.delete(K.proposal(p.id));
    }
    return;
  }
  if (!dry) await ctx.store.delete(K.conflict(p.id));
  // A first link by number or VAT waits for a manager; a rejected pair is treated as no match.
  if (match.kind === "number" || match.kind === "vat") {
    const accountId = match.accountId;
    if (await ctx.store.get(K.rejected(p.id, accountId))) match = { kind: "new" };
    else if (!(await ctx.store.get(K.confirmed(p.id, accountId)))) {
      if (dry) { ctx.log.info("Dry run: would propose a link", { partnerId: p.id, accountId, reason: match.kind }); return; }
      const prev = await ctx.store.get<Proposal>(K.proposal(p.id));
      const same = prev?.accountId === accountId;
      if (!same) r.proposed++;
      await ctx.store.set(K.proposal(p.id), { partnerId: p.id, name: fields.name, accountId, reason: match.kind, foundAt: same ? prev.foundAt : r.now.toISOString() } satisfies Proposal);
      return;
    }
  }
  if (!dry) await ctx.store.delete(K.proposal(p.id));
  let accountId: string;
  let salesperson: string | null;
  if (match.kind === "new") {
    const owner = await ownerFor(r, p.user_id);
    salesperson = owner ? null : p.user_id ? p.user_id[1] : null;
    r.counts.created++;
    if (dry) { ctx.log.info("Dry run: would create account", { partnerId: p.id, ...fields, assigned_to: owner }); return; }
    accountId = (await ctx.data.accounts.create({ ...fields, assigned_to: owner, status: "Active" })).id as string;
  } else {
    accountId = match.accountId;
    const current = (await ctx.data.accounts.get(accountId)) ?? {};
    const diff: Record<string, unknown> = changedFields(current, fields);
    // An account without an owner takes the Odoo salesperson's CRM user; an owner set in the CRM is never replaced.
    const owner = !current.assigned_to && ctx.settings.fillOwners ? await ownerFor(r, p.user_id) : null;
    if (owner) diff.assigned_to = owner;
    if (!Object.keys(diff).length) r.counts.unchanged++;
    else {
      r.counts.updated++;
      if (dry) { ctx.log.info("Dry run: would update account", { partnerId: p.id, accountId, ...diff }); return; }
      await ctx.data.accounts.update(accountId, diff);
    }
    if (dry) return;
    salesperson = current.assigned_to || owner ? null : p.user_id ? p.user_id[1] : null;
  }
  await ctx.store.set(K.partner(p.id), { accountId });
  await ctx.store.set(K.account(accountId), { partnerId: p.id, syncedAt: r.now.toISOString(), salesperson, odooPriceList: p.property_product_pricelist || null } satisfies AccountLink);
}

async function syncPerson(r: Run, p: OdooPartner): Promise<void> {
  const { ctx, dry } = r;
  const parent = p.parent_id ? await ctx.store.get<{ accountId: string }>(K.partner(p.parent_id[0])) : null;
  if (p.active === false || !parent) { r.counts.skipped++; return; }
  const fields = contactFields(p);
  const link = await ctx.store.get<{ contactId: string }>(K.contact(p.id));
  let current = link ? await ctx.data.contacts.get(link.contactId) : null;
  if (!current && fields.email) {
    r.taken ??= new Set((await ctx.store.list("contact:")).map((e) => (e.value as { contactId: string }).contactId));
    // Not "equals": with mode insensitive it is an ILIKE, where _ and % are wildcards.
    const rows = await ctx.data.contacts.find({ where: { accountsIDs: parent.accountId, deletedAt: null, email: { in: [fields.email], mode: "insensitive" } } });
    current = rows.find((c) => !r.taken?.has(c.id as string)) ?? null;
    if (current) r.taken.add(current.id as string);
  }
  if (!current) {
    r.counts.created++;
    if (dry) { ctx.log.info("Dry run: would create contact", { partnerId: p.id, accountId: parent.accountId, ...fields }); return; }
    const row = await ctx.data.contacts.create({ ...fields, accountsIDs: parent.accountId });
    await ctx.store.set(K.contact(p.id), { contactId: row.id as string });
    r.taken?.add(row.id as string);
    return;
  }
  const diff = changedFields(current, fields);
  if (!Object.keys(diff).length) r.counts.unchanged++;
  else {
    r.counts.updated++;
    if (dry) { ctx.log.info("Dry run: would update contact", { partnerId: p.id, contactId: current.id, ...diff }); return; }
    await ctx.data.contacts.update(current.id as string, diff);
  }
  if (!dry) await ctx.store.set(K.contact(p.id), { contactId: current.id as string });
}

const dispatch = (r: Run, p: OdooPartner) => (p.parent_id ? syncPerson(r, p) : syncCustomer(r, p));

/**
 * One partner's failure is logged, counted and marked for retry on the next run, even if Odoo does not change it
 * (review C1); a rejected key stops the run (spec § 3.1). A partner is handled once per run.
 */
async function guarded(r: Run, p: OdooPartner, fn: (r: Run, p: OdooPartner) => Promise<void>) {
  if (r.done.has(p.id)) return;
  r.done.add(p.id);
  try {
    await fn(r, p);
    if (!r.dry) await r.ctx.store.delete(K.retry(p.id));
  } catch (e) {
    if (e instanceof OdooAuthError) throw e;
    r.counts.failed++;
    r.ctx.log.error(`Partner ${p.id} failed: ${e instanceof Error ? e.message : String(e)}`, { partnerId: p.id });
    if (!r.dry) await r.ctx.store.set(K.retry(p.id), {});
  }
}

async function pages(r: Run, domain: unknown[], order: string, fn: (r: Run, p: OdooPartner) => Promise<void>, opts: { archived?: boolean; onPage?: (rows: OdooPartner[]) => Promise<void> } = {}) {
  for (let offset = 0; ; offset += PAGE) {
    const rows = await r.client.call<OdooPartner[]>("res.partner", "search_read", {
      domain, fields: r.fields, limit: PAGE, offset, order, ...(opts.archived ? { context: { active_test: false } } : {}),
    });
    for (const p of rows) await guarded(r, p, fn);
    if (opts.onPage) await opts.onPage(rows);
    // A long import keeps its lock, so a second run cannot start next to it.
    await r.ctx.store.set(K.lock, { until: new Date(r.now.getTime() + Date.now() - r.started + LOCK_MS).toISOString() });
    if (rows.length < PAGE) return;
  }
}

const linkedIds = async (ctx: Ctx) => (await ctx.store.list("partner:")).map((e) => partnerIdOf(e.key));
const newest = (rows: OdooPartner[], prev: string | null) => rows.reduce<string | null>((m, p) => (!m || p.write_date > m ? p.write_date : m), prev);

async function firstImport(r: Run): Promise<string | null> {
  let top: string | null = null;
  await pages(r, [...CUSTOMER, ["active", "=", true]], "id asc", syncCustomer, { onPage: async (rows) => { top = newest(rows, top); } });
  const parents = await linkedIds(r.ctx);
  if (parents.length) {
    await pages(r, [["parent_id", "in", parents], ["type", "=", "contact"], ["active", "=", true]], "id asc", syncPerson, { onPage: async (rows) => { top = newest(rows, top); } });
  }
  return top;
}

/**
 * Changed partners since the cursor, then the ones Odoo did not change but the CRM still owes: unlinked customers
 * (conflicts, failed creates), partners marked for retry, and the people of customers linked in this run.
 * The cursor moves only when the whole run succeeds (review I2).
 */
async function incremental(r: Run, cursor: string): Promise<string | null> {
  const since = odooTime(new Date(fromOdoo(cursor).getTime() - OVERLAP_MS));
  let top: string | null = cursor;
  const track = async (rows: OdooPartner[]) => { top = newest(rows, top); };
  const linked = await linkedIds(r.ctx);
  await pages(r, [["write_date", ">", since], ["parent_id", "=", false], "|", ["customer_rank", ">", 0], ["id", "in", linked]], "write_date asc, id asc", syncCustomer, { archived: true, onPage: track });
  await pages(r, [...CUSTOMER, ["active", "=", true], ["id", "not in", linked]], "id asc", syncCustomer);
  // Confirmed pairs Odoo did not change: the sweep above skips archived customers. A key is done once its
  // partner is linked or the pair can no longer be linked, so it is not re-read every run.
  const confirmed: number[] = [];
  for (const e of await r.ctx.store.list("confirmed:")) {
    const { partnerId, accountId } = confirmedPair(e.key);
    if (linked.includes(partnerId) || !(await linkable(r.ctx, partnerId, accountId))) { if (!r.dry) await r.ctx.store.delete(e.key); }
    else confirmed.push(partnerId);
  }
  if (confirmed.length) await pages(r, [["id", "in", confirmed]], "id asc", syncCustomer, { archived: true });
  const retry = (await r.ctx.store.list("retry:")).map((e) => Number(e.key.slice(6)));
  if (retry.length) await pages(r, [["id", "in", retry]], "id asc", dispatch, { archived: true });
  const parents = await linkedIds(r.ctx);
  if (parents.length) {
    await pages(r, [["write_date", ">", since], ["type", "=", "contact"], ["parent_id", "in", parents]], "write_date asc, id asc", syncPerson, { archived: true, onPage: track });
  }
  const fresh = parents.filter((id) => !linked.includes(id));
  if (fresh.length) await pages(r, [["parent_id", "in", fresh], ["type", "=", "contact"], ["active", "=", true]], "id asc", syncPerson);
  return top;
}

export function summaryText(ctx: Ctx, s: RunSummary): string {
  if (!s.ok) return ctx.t("admin.failed", { error: s.error ?? "?" });
  const counts = ctx.t("admin.counts", { created: s.created, updated: s.updated, unchanged: s.unchanged, skipped: s.skipped, conflicts: s.conflicts, failed: s.failed });
  const parts = [counts];
  if (s.orders?.checked) parts.push(ctx.t("admin.orderCounts", { checked: s.orders.checked, moved: s.orders.moved }));
  if (s.orders?.imported) parts.push(ctx.t("admin.orderImported", { imported: s.orders.imported }));
  return parts.join(" · ");
}

export async function runSync(ctx: Ctx, client: OdooClient, now: Date): Promise<RunSummary> {
  const lock = await ctx.store.get<{ until: string }>(K.lock);
  const dry = ctx.settings.dryRun;
  if (lock && Date.parse(lock.until) > now.getTime()) {
    ctx.log.info("Sync skipped: another run is in progress");
    return { at: now.toISOString(), ok: false, dryRun: dry, ...zero(), error: ctx.t("admin.running") };
  }
  await ctx.store.set(K.lock, { until: new Date(now.getTime() + LOCK_MS).toISOString() });
  const started = Date.now();
  const r: Run = { ctx, client, now, dry, counts: zero(), fields: [], countries: new Map(), owners: new Map(), started, done: new Set(), proposed: 0 };
  let summary: RunSummary;
  try {
    const available = await client.call<Record<string, unknown>>("res.partner", "fields_get", { attributes: ["type"] });
    r.fields = PARTNER_FIELDS.filter((f) => f in available);
    r.countries = new Map((await client.call<{ id: number; code: string }[]>("res.country", "search_read", { domain: [], fields: ["code"] })).map((c) => [c.id, c.code]));
    const cursor = await ctx.store.get<{ at: string }>(K.cursor);
    const top = cursor ? await incremental(r, cursor.at) : await firstImport(r);
    r.catalog = await syncCatalog({ ctx, client, dry, now });
    try {
      r.orders = await syncOrderStatuses({ ctx, client, dry, now });
    } catch (e) {
      if (e instanceof OdooAuthError) throw e;
      ctx.log.error(`Order statuses failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      const imported = await syncOrdersIn({ ctx, client, dry, now });
      r.orders = { ...(r.orders ?? { checked: 0, moved: 0 }), imported };
    } catch (e) {
      if (e instanceof OdooAuthError) throw e;
      ctx.log.error(`Orders from Odoo failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!dry && top) await ctx.store.set(K.cursor, { at: top });
    if (r.proposed) await tell(ctx, { roles: ["manager", "admin"], subject: ctx.t("mail.proposalsSubject", { count: r.proposed }), text: ctx.t("mail.proposalsText", { count: r.proposed }) });
    summary = { at: now.toISOString(), ok: true, dryRun: dry, ...r.counts, catalog: r.catalog, orders: r.orders };
    await ctx.store.set(K.failures, { count: 0 });
    ctx.log.info(`Sync finished${dry ? " (dry run)" : ""}`, { ...r.counts, ms: Date.now() - started });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    summary = { at: now.toISOString(), ok: false, dryRun: dry, ...r.counts, catalog: r.catalog, orders: r.orders, error };
    ctx.log.error(`Sync failed: ${error}`, { ...r.counts });
    const failures = ((await ctx.store.get<{ count: number }>(K.failures))?.count ?? 0) + 1;
    await ctx.store.set(K.failures, { count: failures });
    if (failures === 3) await tell(ctx, { roles: ["admin"], subject: ctx.t("mail.failingSubject"), text: ctx.t("mail.failingText", { error }) });
  } finally {
    await ctx.store.delete(K.lock);
  }
  await ctx.store.set(K.lastRun, summary);
  return summary;
}

/**
 * Ruling 2: the cron runs every 5 minutes; a sync starts when syncMinutes have passed since the last one.
 * In dry run the schedule is paused; "Sync now" still runs (review).
 */
export async function scheduledSync(ctx: Ctx, now: Date, client: OdooClient = jsonClient(ctx)): Promise<boolean> {
  if (ctx.settings.dryRun) return false;
  const last = await ctx.store.get<RunSummary>(K.lastRun);
  if (last && now.getTime() - Date.parse(last.at) < ctx.settings.syncMinutes * 60_000 - SLACK_MS) return false;
  await runSync(ctx, client, now);
  return true;
}
