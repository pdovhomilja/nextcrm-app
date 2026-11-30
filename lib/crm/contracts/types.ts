import type { crm_Contracts_Status } from "@prisma/client";

/** Contract fields a caller may set: the contract form's and the MCP tools' fields. A key left out is not touched. */
export interface ContractInput {
  title?: string;
  value?: number;
  startDate?: Date;
  endDate?: Date;
  renewalReminderDate?: Date;
  customerSignedDate?: Date;
  companySignedDate?: Date;
  description?: string;
  status?: crm_Contracts_Status;
  account?: string;
  assigned_to?: string;
  currency?: string;
  type?: string;
  /** Legacy version counter; only the edit form sends it. */
  v?: number;
}

export type ContractCreateInput = ContractInput & { title: string; value: number };

/** A line item created together with its contract (crm_create_contract). */
export interface ContractLineItemInput {
  productId?: string;
  name: string;
  sku?: string;
  description?: string;
  quantity: number;
  unit_price: number;
  discount_type: "PERCENTAGE" | "FIXED";
  discount_value: number;
  line_total: number;
  currency: string;
  sort_order: number;
}

/**
 * The keys of ContractInput, as a record so the compiler keeps the two in step. The service copies only
 * these keys from its input, so a caller cannot write the creator, the exchange rate or deletedAt through it.
 */
const FIELDS: Record<keyof ContractInput, true> = {
  title: true, value: true, startDate: true, endDate: true, renewalReminderDate: true, customerSignedDate: true,
  companySignedDate: true, description: true, status: true, account: true, assigned_to: true, currency: true,
  type: true, v: true,
};
export const CONTRACT_FIELDS = Object.keys(FIELDS) as (keyof ContractInput)[];

export type ContractErrorCode = "forbidden";

/** Domain error; each caller maps it to its own response. */
export class ContractError extends Error {
  constructor(public readonly code: ContractErrorCode, message?: string) {
    super(message ?? code);
    this.name = "ContractError";
  }
}
