import type { ReactNode } from "react";
import type { z } from "zod";

export const LOCALES = ["en", "cz", "de", "uk", "nb", "ar", "sv", "hu"] as const;
export type Locale = (typeof LOCALES)[number];

/** `partner` is an external user (a distributor); plugin slots never include him unless they list the role. */
export type Role = "user" | "manager" | "admin" | "partner";

export const ENTITIES = ["account", "contact", "lead", "opportunity", "order"] as const;
export type Entity = (typeof ENTITIES)[number];

export type BeforeOperation = "beforeCreate" | "beforeUpdate" | "beforeDelete";
export type AfterOperation = "created" | "updated" | "deleted";

export const PERMISSIONS = [
  "accounts:read", "accounts:write",
  "contacts:read", "contacts:write",
  "leads:read", "leads:write",
  "opportunities:read", "opportunities:write",
  "orders:read", "orders:write",
  "invoices:read", "payments:create",
  "activities:read", "users:read", "products:read", "products:write", "priceLists:read", "priceLists:write",
  "notify", "http",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export type Actor =
  | { type: "user"; userId: string; role: Role }
  | { type: "token"; userId: string; role: Role }
  | { type: "system" }
  | { type: "plugin"; pluginId: string };

export type RecordData = Record<string, unknown>;

export interface FindArgs {
  where?: RecordData;
  orderBy?: RecordData | RecordData[];
  take?: number;
  skip?: number;
}

export interface ReadApi {
  get(id: string): Promise<RecordData | null>;
  find(args?: FindArgs): Promise<RecordData[]>;
}

export interface EntityApi extends ReadApi {
  create(data: RecordData): Promise<RecordData>;
  update(id: string, data: RecordData): Promise<RecordData>;
}

export type PluginOrderStatus = "SENT" | "CONFIRMED" | "DELIVERED" | "INVOICED" | "PAID" | "SYNC_FAILED" | "CANCELLED";
export interface OrderLineInput { productId: string; quantity: number | string; unitPrice: number | string }
export interface ExternalOrderInput {
  accountId: string;
  externalRef: string;
  status: Exclude<PluginOrderStatus, "SYNC_FAILED">;
  currency?: string;
  /** ISO day (YYYY-MM-DD) of the order in the external system; defaults to today. */
  orderDate?: string;
  note?: string | null;
  lines: OrderLineInput[];
}
export interface OrderUpdateInput {
  status?: PluginOrderStatus;
  externalRef?: string;
  /** EXTERNAL orders only. */
  orderDate?: string;
  note?: string | null;
  /** EXTERNAL orders only: replaces all lines. */
  lines?: OrderLineInput[];
}
/** Orders: `get` includes `lines`; plugins create only EXTERNAL orders and set only forward or failure statuses. */
export interface OrdersApi extends ReadApi {
  create(data: ExternalOrderInput): Promise<RecordData>;
  update(id: string, data: OrderUpdateInput): Promise<RecordData>;
}

/** What a payment plugin needs to know about an invoice. Amounts have two decimals, such as "1210.00". */
export interface InvoiceRecord {
  id: string;
  /** Null for a draft. */
  number: string | null;
  type: "INVOICE" | "CREDIT_NOTE" | "PROFORMA";
  status: "DRAFT" | "ISSUED" | "SENT" | "PARTIALLY_PAID" | "PAID" | "OVERDUE" | "CANCELLED" | "DISPUTED" | "REFUNDED" | "WRITTEN_OFF";
  accountId: string;
  currency: string;
  grandTotal: string;
  paidTotal: string;
  /** As stored: without the credit notes. Never negative. What can still be asked for is `amountOwed`. */
  balanceDue: string;
  /**
   * What the customer still owes: the balance less the credit notes of the invoice. A payment link must use this amount.
   * Null: no payment link. Nothing is owed, the invoice takes no payment, or a credit note is in another currency.
   * Computed, so `find` cannot filter or sort on it.
   */
  amountOwed: string | null;
  dueDate: Date | null;
}
export interface InvoicePaymentInput {
  invoiceId: string;
  /** The payment's number at the gateway, at most 255 characters. Each plugin can use a number for one payment only. */
  externalId: string;
  /** More than 0, in plain digits with at most two decimals, such as 1210.5 or "1210.50". */
  amount: number | string;
  /** ISO 4217, upper case. Must be the currency of the invoice. */
  currency: string;
  /** From 2000 to tomorrow. */
  paidAt: Date;
  /** "Bank Transfer", "Card", "Cash", "Check", "PayPal" and "Other" are shown translated, anything else as it is. */
  method: string;
}
export interface InvoicePaymentResult {
  /** `already_recorded`: this call wrote nothing. `deleted`: nor did it, because an admin deleted the payment. */
  status: "recorded" | "already_recorded" | "deleted";
  paymentId: string;
  /**
   * By how much the payments and credit notes of the invoice are more than its total by now; "0.00" when they are not.
   * Null: not known, because a credit note is in another currency. Alert a person unless it is "0.00".
   */
  overpaid: string | null;
}
/**
 * - `invalid_input`: an amount, number, method or date that can never be recorded, or more than an invoice can hold
 * - `not_found`: no such invoice
 * - `not_payable`: a credit note, or a status that takes no payment (draft, cancelled…)
 * - `wrong_currency`: the invoice is in another currency
 * - `external_id_used`: this plugin recorded that number for another invoice or amount
 */
export type PaymentRefusal = "invalid_input" | "not_found" | "not_payable" | "wrong_currency" | "external_id_used";
/** `recordPayment` wrote nothing, and trying again will not help: a person has to look at it. */
export class PaymentRefusedError extends Error {
  constructor(public readonly code: PaymentRefusal, message: string) {
    super(message);
    this.name = "PaymentRefusedError";
  }
}
/** Plugins read invoices and add payments; amounts, lines and status follow from the payments. */
export interface InvoicesApi {
  get(id: string): Promise<InvoiceRecord | null>;
  /** Filters and sorts on the fields of InvoiceRecord only, except `amountOwed`. */
  find(args?: FindArgs): Promise<InvoiceRecord[]>;
  recordPayment(payment: InvoicePaymentInput): Promise<InvoicePaymentResult>;
}

export interface ActivityQuery {
  types?: string[];
  status?: "scheduled" | "completed" | "cancelled";
  since?: Date;
  take?: number;
  skip?: number;
}

export interface ActivitiesApi extends Pick<ReadApi, "find"> {
  /** Activities linked to the record (crm_ActivityLinks), newest first, soft-deleted excluded, at most 100. */
  findForRecord(entity: Entity, id: string, query?: ActivityQuery): Promise<RecordData[]>;
}

export interface ExternalProductInput {
  name: string; sku: string | null; description: string | null; type: "PRODUCT" | "SERVICE";
  status: "ACTIVE" | "ARCHIVED"; unit_price: string; unit_cost: string | null; currency: string;
  tax_rate: string | null; unit: string | null; categoryRef: string | null;
}
export interface ExternalRuleInput {
  appliesTo: "ALL" | "CATEGORY" | "PRODUCT"; productRef: string | null; categoryRef: string | null;
  minQuantity: string; dateStart: string | null; dateEnd: string | null;
  computePrice: "FIXED" | "PERCENTAGE" | "FORMULA"; fixedPrice: string | null; percentPrice: string | null;
  base: "LIST_PRICE" | "COST" | "PRICE_LIST"; basePriceListRef: string | null;
  priceDiscount: string; priceSurcharge: string; priceRound: string | null; priceMinMargin: string | null; priceMaxMargin: string | null;
  externalRef: string | null;
}
/** Plugins write only EXTERNAL rows, keyed by the external system's id (catalog spec § 2.3). */
export interface ProductsApi extends ReadApi {
  /** `adoptBySku` (SDK 0.2.5): a live CRM product with the same SKU becomes this external product instead of blocking it. */
  upsertExternal(ref: string, fields: ExternalProductInput, opts?: { adoptBySku?: boolean }): Promise<{ id: string; created: boolean; adopted?: boolean }>;
  findExternal(): Promise<{ id: string; ref: string; status: string }[]>;
}
export interface ExternalCategory { id: string; ref: string; name: string; parentRef: string | null }
export interface ProductCategoriesApi {
  upsertExternal(ref: string, fields: { name: string; parentRef: string | null }): Promise<{ id: string }>;
  /** SDK 0.2.6: every EXTERNAL category; `parentRef` is the parent's ref, null when there is none or it is not external. */
  findExternal(): Promise<ExternalCategory[]>;
}
export interface ExternalPriceList { id: string; ref: string; name: string; currency: string; isActive: boolean }
export interface PriceListsApi {
  findExternal(): Promise<ExternalPriceList[]>;
  /** Writes the list and replaces all its rules in one transaction; an unknown ref fails the whole call. */
  replaceExternal(ref: string, list: { name: string; currency: string; isActive: boolean }, rules: ExternalRuleInput[]): Promise<{ id: string }>;
}
/** `ruleBase` is the base (LIST_PRICE, COST, PRICE_LIST) of the rule that priced it, null when no rule did. */
export interface PriceQuote { price: string; currency: string; ruleId: string | null; ruleBase: string | null }
export interface PricesApi { get(input: { priceListId: string; productId: string; quantity: string }): Promise<PriceQuote> }

export interface DataApi {
  accounts: EntityApi;
  contacts: EntityApi;
  leads: EntityApi;
  opportunities: EntityApi;
  orders: OrdersApi;
  invoices: InvoicesApi;
  activities: ActivitiesApi;
  users: ReadApi;
  products: ProductsApi;
  productCategories: ProductCategoriesApi;
  priceLists: PriceListsApi;
  prices: PricesApi;
}

export interface StoreEntry { key: string; value: unknown }

export interface RecordStore {
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix?: string): Promise<StoreEntry[]>;
  /** Atomic lock: true when this caller now holds `key` for `ms` milliseconds; false while someone else holds it. Release with delete(key). */
  claim(key: string, ms: number): Promise<boolean>;
}

export interface PluginStore extends RecordStore {
  forRecord(entity: Entity, id: string): RecordStore;
}

export interface PluginLogger {
  debug(message: string, context?: RecordData): void;
  info(message: string, context?: RecordData): void;
  warn(message: string, context?: RecordData): void;
  error(message: string, context?: RecordData): void;
}

export interface PluginHttp {
  fetch(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<Response>;
}

export interface NotifyInput {
  userIds?: string[];
  roles?: Role[];
  subject: string;
  text: string;
}

export type MessageParams = Record<string, string | number>;

export interface PluginContext<S = RecordData, K = RecordData> {
  plugin: { id: string; version: string };
  actor: Actor;
  locale: Locale;
  settings: S;
  secrets: K;
  data: DataApi;
  store: PluginStore;
  http: PluginHttp;
  notify(input: NotifyInput): Promise<void>;
  log: PluginLogger;
  t(key: string, params?: MessageParams): string;
}

export type RuleResult =
  | { kind: "allow" }
  | { kind: "reject"; messageKey: string; params?: MessageParams }
  | { kind: "modify"; patch: RecordData };

export interface RuleInput {
  entity: Entity;
  operation: BeforeOperation;
  recordId: string | null;
  data: RecordData;
  existing: RecordData | null;
}

export type RuleHandler<S = RecordData, K = RecordData> =
  (input: RuleInput, ctx: PluginContext<S, K>) => RuleResult | Promise<RuleResult>;

export interface RuleOptions { onError?: "block" | "allow"; priority?: number }

export interface AfterInput {
  entity: Entity;
  operation: AfterOperation;
  recordId: string;
  /** Who made the write. */
  actor?: Actor;
  /** Updates only: keys of the update data whose value differs from the stored row ("v" excluded). */
  changed?: string[];
}
export type AfterHandler<S = RecordData, K = RecordData> =
  (input: AfterInput, ctx: PluginContext<S, K>) => Promise<void> | void;

export type EventHandler<S = RecordData, K = RecordData> =
  (data: RecordData, ctx: PluginContext<S, K>) => Promise<void> | void;

export type JobHandler<S = RecordData, K = RecordData> =
  (ctx: PluginContext<S, K>) => Promise<void> | void;

export interface AccountSlotProps<S = RecordData, K = RecordData> {
  accountId: string;
  ctx: PluginContext<S, K>;
}

export interface OrderSlotProps<S = RecordData, K = RecordData> {
  orderId: string;
  ctx: PluginContext<S, K>;
}

export interface ProductSlotProps<S = RecordData, K = RecordData> {
  productId: string;
  ctx: PluginContext<S, K>;
}

export interface InvoiceSlotProps<S = RecordData, K = RecordData> {
  invoiceId: string;
  ctx: PluginContext<S, K>;
  /** A button that runs one of the plugin's invoice actions for this invoice with `input`. */
  actionButton: (button: { action: string; input: Record<string, string>; label: string }) => ReactNode;
}

export interface PageProps<S = RecordData, K = RecordData> {
  path: string[];
  searchParams: Record<string, string | string[] | undefined>;
  ctx: PluginContext<S, K>;
  /** A button that runs one of the plugin's page actions with `input`; the host checks the caller's role. */
  actionButton: (button: { action: string; input: Record<string, string>; label: string }) => ReactNode;
}

export interface AdminSectionProps<S = RecordData, K = RecordData> { ctx: PluginContext<S, K> }

export type ServerComponent<P> = (props: P) => ReactNode | Promise<ReactNode>;

export interface CompanyRecord {
  name: string;
  registrationNumber: string;
  country: string;           // ISO 3166-1 alpha-2, upper case
  vat?: string;
  street?: string;
  city?: string;
  postalCode?: string;
}

export interface CompanyRegistryProvider<S = RecordData, K = RecordData> {
  countries: string[];       // ISO 3166-1 alpha-2, upper case
  lookup(registrationNumber: string, country: string, ctx: PluginContext<S, K>): Promise<CompanyRecord | null>;
  validateVat?(vat: string, ctx: PluginContext<S, K>): Promise<boolean>;
}

export interface RuleRegistration { entity: Entity; operation: BeforeOperation; handler: RuleHandler<any, any>; onError: "block" | "allow"; priority: number }
export interface AfterRegistration { entity: Entity; operation: AfterOperation; handler: AfterHandler<any, any> }
export interface EventRegistration { event: string; handler: EventHandler<any, any> }
export interface CronRegistration { id: string; schedule: string; handler: JobHandler<any, any> }
export interface AccountTabRegistration { id: string; title: string; component: ServerComponent<AccountSlotProps<any, any>>; roles: Role[] }
export interface AccountPanelRegistration { id: string; component: ServerComponent<AccountSlotProps<any, any>>; roles: Role[] }
export interface OrderPanelRegistration { id: string; component: ServerComponent<OrderSlotProps<any, any>>; roles: Role[] }
export interface ProductPanelRegistration { id: string; component: ServerComponent<ProductSlotProps<any, any>>; roles: Role[] }
/** Shown to those who may add a payment to the invoice, never to partners. Not on drafts, paid or cancelled invoices and credit notes. */
export interface InvoicePanelRegistration { id: string; component: ServerComponent<InvoiceSlotProps<any, any>> }
export interface PageRegistration { path: string; title: string; component: ServerComponent<PageProps<any, any>>; roles: Role[]; nav?: { label: string } }
/** A button on the plugin's admin page; the host runs the handler with the plugin's context and shows the returned text. */
export interface AdminActionRegistration { id: string; label: string; handler: (ctx: PluginContext<any, any>) => Promise<string | void> }
/** A button on a plugin page; the host runs the handler only for the listed roles (never partners) and shows the returned text. */
export interface PageActionRegistration { id: string; roles: Role[]; handler: (ctx: PluginContext<any, any>, input: Record<string, string>) => Promise<string | void> }
/** A button on an invoice panel; the host runs the handler only for a user who is shown the panel of that invoice, and shows the returned text. */
export interface InvoiceActionRegistration { id: string; handler: (ctx: PluginContext<any, any>, invoiceId: string, input: Record<string, string>) => Promise<string | void> }

export interface PluginExtensions {
  rules: RuleRegistration[];
  afters: AfterRegistration[];
  events: EventRegistration[];
  crons: CronRegistration[];
  accountTabs: AccountTabRegistration[];
  accountPanels: AccountPanelRegistration[];
  orderPanels: OrderPanelRegistration[];
  productPanels: ProductPanelRegistration[];
  invoicePanels: InvoicePanelRegistration[];
  pages: PageRegistration[];
  adminSections: ServerComponent<AdminSectionProps<any, any>>[];
  adminActions: AdminActionRegistration[];
  pageActions: PageActionRegistration[];
  invoiceActions: InvoiceActionRegistration[];
  companyRegistries: CompanyRegistryProvider<any, any>[];
}

export interface ExtensionBuilder<S, K> {
  rule(entity: Entity, operation: BeforeOperation, handler: RuleHandler<S, K>, options?: RuleOptions): void;
  after(entity: Entity, operation: AfterOperation, handler: AfterHandler<S, K>): void;
  on(event: string, handler: EventHandler<S, K>): void;
  cron(id: string, schedule: string, handler: JobHandler<S, K>): void;
  accountTab(tab: { id: string; title: string; component: ServerComponent<AccountSlotProps<S, K>>; roles?: Role[] }): void;
  accountPanel(panel: { id: string; component: ServerComponent<AccountSlotProps<S, K>>; roles?: Role[] }): void;
  orderPanel(panel: { id: string; component: ServerComponent<OrderSlotProps<S, K>>; roles?: Role[] }): void;
  productPanel(panel: { id: string; component: ServerComponent<ProductSlotProps<S, K>>; roles?: Role[] }): void;
  invoicePanel(panel: { id: string; component: ServerComponent<InvoiceSlotProps<S, K>> }): void;
  page(page: { path: string; title: string; component: ServerComponent<PageProps<S, K>>; roles?: Role[]; nav?: { label: string } }): void;
  adminSection(component: ServerComponent<AdminSectionProps<S, K>>): void;
  adminAction(action: { id: string; label: string; handler: (ctx: PluginContext<S, K>) => Promise<string | void> }): void;
  pageAction(action: { id: string; roles: Role[]; handler: (ctx: PluginContext<S, K>, input: Record<string, string>) => Promise<string | void> }): void;
  invoiceAction(action: { id: string; handler: (ctx: PluginContext<S, K>, invoiceId: string, input: Record<string, string>) => Promise<string | void> }): void;
  companyRegistry(provider: CompanyRegistryProvider<S, K>): void;
}

type AnyObject = z.ZodObject<any>;

export interface PluginManifest<S extends AnyObject, K extends AnyObject> {
  id: string;
  name: string;
  version: string;
  sdk: string;
  description: string;
  permissions: Permission[];
  settings?: S;
  secrets?: K;
  extensions: (x: ExtensionBuilder<z.infer<S>, z.infer<K>>) => void;
  onInstall?: (ctx: PluginContext<z.infer<S>, z.infer<K>>) => Promise<void> | void;
  onUpgrade?: (ctx: PluginContext<z.infer<S>, z.infer<K>>, fromVersion: string) => Promise<void> | void;
  onUninstall?: (ctx: PluginContext<z.infer<S>, z.infer<K>>) => Promise<void> | void;
}

export interface PluginDefinition {
  id: string;
  name: string;
  version: string;
  sdk: string;
  description: string;
  permissions: Permission[];
  settings: AnyObject;
  secrets: AnyObject;
  extensions: PluginExtensions;
  onInstall?: (ctx: PluginContext<any, any>) => Promise<void> | void;
  onUpgrade?: (ctx: PluginContext<any, any>, fromVersion: string) => Promise<void> | void;
  onUninstall?: (ctx: PluginContext<any, any>) => Promise<void> | void;
}
