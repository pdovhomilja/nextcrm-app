import { PaymentRefusedError } from "./types";
import type { ActivityQuery, Actor, Entity, EntityApi, ExternalProductInput, ExternalRuleInput, FindArgs, InvoicePaymentInput, InvoicePaymentResult, InvoiceRecord, InvoicesApi, NotifyInput, OrdersApi, PluginContext, PluginStore, PriceQuote, RecordData, RecordStore } from "./types";

type Tables = "accounts" | "contacts" | "leads" | "opportunities" | "orders" | "invoices" | "users" | "products" | "activities" | "productCategories" | "priceLists" | "priceListRules";

function matchValue(actual: unknown, v: unknown): boolean {
  if (v === null) return actual == null; // an unset column is null in the database
  if (typeof v !== "object") return actual === v;
  const f = v as { in?: unknown[]; equals?: unknown; mode?: string };
  const same = (x: unknown) => f.mode === "insensitive" && typeof actual === "string" && typeof x === "string"
    ? actual.toLowerCase() === x.toLowerCase() : actual === x;
  if (Array.isArray(f.in)) return f.in.some(same);
  if ("equals" in f) return same(f.equals);
  return actual === v;
}

function matches(row: RecordData, where?: RecordData) {
  return !where || Object.entries(where).every(([k, v]) => matchValue(row[k], v));
}

function table(rows: RecordData[]): EntityApi {
  let seq = 0;
  return {
    async get(id) { return rows.find((r) => r.id === id) ?? null; },
    async find(args: FindArgs = {}) {
      const out = rows.filter((r) => matches(r, args.where));
      const [[field, dir] = []] = Object.entries((Array.isArray(args.orderBy) ? args.orderBy[0] : args.orderBy) ?? {});
      if (field) out.sort((a, b) => (String(a[field]) < String(b[field]) ? -1 : String(a[field]) > String(b[field]) ? 1 : 0) * (dir === "desc" ? -1 : 1));
      return out.slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? out.length));
    },
    async create(data) { const row = { id: `test-${++seq}`, ...data }; rows.push(row); return row; },
    async update(id, data) {
      const row = rows.find((r) => r.id === id);
      if (!row) throw new Error(`Not found: ${id}`);
      Object.assign(row, data);
      return row;
    },
  };
}

function memoryStore(map: Map<string, unknown>, scope: string): RecordStore {
  const k = (key: string) => `${scope}|${key}`;
  return {
    async get(key) { return (map.has(k(key)) ? map.get(k(key)) : null) as never; },
    async set(key, value) { map.set(k(key), JSON.parse(JSON.stringify(value))); },
    async delete(key) { map.delete(k(key)); },
    async list(prefix = "") {
      return Array.from(map.entries())
        .filter(([key]) => key.startsWith(`${scope}|${prefix}`))
        .map(([key, value]) => ({ key: key.slice(scope.length + 1), value }));
    },
    async claim(key, ms) {
      const held = map.get(k(key)) as { until?: string } | undefined;
      if (held?.until && Date.parse(held.until) > Date.now()) return false;
      map.set(k(key), { until: new Date(Date.now() + ms).toISOString() });
      return true;
    },
  };
}

function activities(rows: RecordData[]) {
  return {
    find: table(rows).find,
    async findForRecord(entity: Entity, id: string, q: ActivityQuery = {}) {
      const linked = rows.filter((r) =>
        (r.links as { entityType: string; entityId: string }[] | undefined)?.some((l) => l.entityType === entity && l.entityId === id)
        && r.deletedAt == null
        && (!q.types?.length || q.types.includes(r.type as string))
        && (!q.status || r.status === q.status)
        && (!q.since || new Date(r.date as string) >= q.since));
      linked.sort((a, b) => new Date(b.date as string).getTime() - new Date(a.date as string).getTime());
      const skip = q.skip ?? 0;
      return linked.slice(skip, skip + Math.min(q.take ?? 100, 100));
    },
  };
}

/**
 * Refuses and counts as the host does, but checks only the amount of the input. A credit note is a row with
 * `originalInvoiceId`; `amountOwed` is computed from the rows. A payment cannot be deleted here.
 */
function invoices(rows: RecordData[]): InvoicesApi {
  const { get, find } = table(rows);
  const payments: (InvoicePaymentInput & { id: string })[] = [];
  const credited = (invoice: RecordData) => {
    const notes = rows.filter((r) => r.type === "CREDIT_NOTE" && r.originalInvoiceId === invoice.id && !["DRAFT", "CANCELLED"].includes(r.status as string));
    return notes.some((n) => n.currency !== invoice.currency) ? null : notes.reduce((sum, n) => sum + Number(n.grandTotal), 0);
  };
  const takesPayment = (invoice: RecordData) =>
    invoice.type !== "CREDIT_NOTE" && ["ISSUED", "SENT", "PARTIALLY_PAID", "OVERDUE", "PAID"].includes(invoice.status as string);
  const record = ({ originalInvoiceId: _, ...row }: RecordData) => {
    const credit = credited(row);
    const owed = credit === null || !takesPayment(row) ? 0 : Number(row.balanceDue) - credit;
    return { ...row, amountOwed: owed > 0 ? owed.toFixed(2) : null } as unknown as InvoiceRecord;
  };
  return {
    async get(id) { const row = await get(id); return row && record(row); },
    async find(args) { return (await find(args)).map(record); },
    async recordPayment(input) {
      if (!/^\d+(\.\d{1,2})?$/.test(String(input.amount)) || Number(input.amount) <= 0) throw new PaymentRefusedError("invalid_input", `Invalid payment amount: ${input.amount}`);
      const invoice = rows.find((r) => r.id === input.invoiceId);
      if (!invoice) throw new PaymentRefusedError("not_found", `Invoice not found: ${input.invoiceId}`);
      if (invoice.currency !== input.currency) throw new PaymentRefusedError("wrong_currency", `The invoice is in ${invoice.currency}`);
      const result = (status: InvoicePaymentResult["status"], paymentId: string) => {
        const credit = credited(invoice);
        return { status, paymentId, overpaid: credit === null ? null : Math.max(Number(invoice.paidTotal) + credit - Number(invoice.grandTotal), 0).toFixed(2) };
      };
      const known = payments.find((p) => p.externalId === input.externalId);
      if (known) {
        if (known.invoiceId !== input.invoiceId || Number(known.amount) !== Number(input.amount)) throw new PaymentRefusedError("external_id_used", `Payment ${input.externalId} is already recorded`);
        return result("already_recorded", known.id);
      }
      if (!takesPayment(invoice)) {
        throw new PaymentRefusedError("not_payable", `A ${invoice.status} ${invoice.type} takes no payment`);
      }
      const id = `payment-${payments.length + 1}`;
      payments.push({ ...input, id });
      const paid = Number(invoice.paidTotal) + Number(input.amount);
      const due = Math.max(Number(invoice.grandTotal) - paid, 0);
      Object.assign(invoice, { paidTotal: paid.toFixed(2), balanceDue: due.toFixed(2), status: Number((due - (credited(invoice) ?? 0)).toFixed(2)) > 0 ? "PARTIALLY_PAID" : "PAID" });
      return result("recorded", id);
    },
  };
}

function externalProducts(rows: RecordData[]) {
  const t = table(rows);
  return {
    ...t,
    async upsertExternal(ref: string, f: ExternalProductInput, opts: { adoptBySku?: boolean } = {}) {
      const row = rows.find((r) => r.source === "EXTERNAL" && r.externalRef === ref);
      if (row) { Object.assign(row, f); return { id: row.id as string, created: false }; }
      const clash = f.sku ? rows.find((r) => r.sku === f.sku) : undefined;
      if (clash && opts.adoptBySku && clash.source !== "EXTERNAL" && clash.deletedAt == null) {
        Object.assign(clash, f, { source: "EXTERNAL", externalRef: ref });
        return { id: clash.id as string, created: false, adopted: true };
      }
      if (clash) throw new Error(`SKU used by a ${clash.source === "EXTERNAL" ? "different external" : "CRM"} product: ${f.sku}`);
      const created = await t.create({ ...f, source: "EXTERNAL", externalRef: ref, deletedAt: null });
      return { id: created.id as string, created: true };
    },
    async findExternal() {
      return rows.filter((r) => r.source === "EXTERNAL" && r.deletedAt == null).map((r) => ({ id: r.id as string, ref: r.externalRef as string, status: r.status as string }));
    },
  };
}

function externalCategories(rows: RecordData[]) {
  const t = table(rows);
  return {
    async upsertExternal(ref: string, f: { name: string; parentRef: string | null }) {
      const row = rows.find((r) => r.externalRef === ref);
      if (row) { Object.assign(row, f); return { id: row.id as string }; }
      return { id: (await t.create({ ...f, source: "EXTERNAL", externalRef: ref })).id as string };
    },
    async findExternal() {
      return rows.filter((r) => r.source === "EXTERNAL")
        .map((r) => ({ id: r.id as string, ref: r.externalRef as string, name: r.name as string, parentRef: (r.parentRef as string | null | undefined) ?? null }));
    },
  };
}

function externalLists(lists: RecordData[], rules: RecordData[]) {
  const t = table(lists);
  return {
    async findExternal() {
      return lists.map((l) => ({ id: l.id as string, ref: l.externalRef as string, name: l.name as string, currency: l.currency as string, isActive: l.isActive as boolean }));
    },
    async replaceExternal(ref: string, list: { name: string; currency: string; isActive: boolean }, next: ExternalRuleInput[]) {
      let row = lists.find((l) => l.externalRef === ref);
      if (row) Object.assign(row, list); else row = await t.create({ ...list, source: "EXTERNAL", externalRef: ref });
      for (let i = rules.length - 1; i >= 0; i--) if (rules[i].priceListId === row.id) rules.splice(i, 1);
      rules.push(...next.map((r) => ({ ...r, priceListId: row!.id })));
      return { id: row.id as string };
    },
  };
}

export function createTestContext(opts: {
  pluginId?: string;
  settings?: RecordData;
  secrets?: RecordData;
  actor?: Actor;
  data?: Partial<Record<Tables, RecordData[]>>;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  prices?: (input: { priceListId: string; productId: string; quantity: string }) => Promise<PriceQuote>;
} = {}): PluginContext & { logs: { level: string; message: string }[]; notifications: NotifyInput[] } {
  const d = opts.data ?? {};
  const map = new Map<string, unknown>();
  const logs: { level: string; message: string }[] = [];
  const notifications: NotifyInput[] = [];
  const log = (level: string) => (message: string) => { logs.push({ level, message }); };
  const store: PluginStore = { ...memoryStore(map, ""), forRecord: (entity, id) => memoryStore(map, `${entity}:${id}`) };
  return {
    plugin: { id: opts.pluginId ?? "test-plugin", version: "0.0.0" },
    actor: opts.actor ?? { type: "system" },
    locale: "en",
    settings: opts.settings ?? {},
    secrets: opts.secrets ?? {},
    data: {
      accounts: table(d.accounts ?? []),
      contacts: table(d.contacts ?? []),
      leads: table(d.leads ?? []),
      opportunities: table(d.opportunities ?? []),
      orders: table(d.orders ?? []) as unknown as OrdersApi,
      invoices: invoices(d.invoices ?? []),
      users: table(d.users ?? []),
      products: externalProducts(d.products ?? []),
      productCategories: externalCategories(d.productCategories ?? []),
      priceLists: externalLists(d.priceLists ?? [], d.priceListRules ?? []),
      prices: {
        async get(input) {
          if (!opts.prices) throw new Error("No prices mock configured");
          return opts.prices(input);
        },
      },
      activities: activities(d.activities ?? []),
    },
    store,
    http: {
      fetch: async (url, init) => {
        if (!opts.fetch) throw new Error("No fetch mock configured");
        return opts.fetch(url, init);
      },
    },
    notify: async (input) => { notifications.push(input); },
    log: { debug: log("debug"), info: log("info"), warn: log("warn"), error: log("error") },
    t: (key) => key,
    logs,
    notifications,
  };
}
