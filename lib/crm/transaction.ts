import { prismadb } from "@/lib/prisma";
import { getPluginStates } from "@/lib/plugins/state";

type TxClient = Parameters<Parameters<typeof prismadb.$transaction>[0]>[0];

/**
 * One transaction several CRM service writes share. The services write their rows through `db`
 * and queue their audit rows, events and mails in `after`, which runs only once it has committed.
 */
export type CrmTx = { db: TxClient; after: (() => Promise<void>)[] };

/** A client that can read accounts: `prismadb`, or a transaction's client that also sees its uncommitted rows. */
export type AccountsReader = Pick<typeof prismadb, "crm_Accounts">;

/** The same for contacts. */
export type ContactsReader = Pick<typeof prismadb, "crm_Contacts">;

/** The client a service writes through: the transaction's, or `prismadb` outside one. */
export function dbOf(tx: CrmTx | undefined) {
  return tx?.db ?? prismadb;
}

/**
 * The writes are committed once `$transaction` returns, so a failing queued step is logged and the
 * others still run; the caller gets its result either way.
 */
export async function crmTransaction<T>(fn: (tx: CrmTx) => Promise<T>): Promise<T> {
  const after: CrmTx["after"] = [];
  // A CRM write reads the plugin list when its cache has expired. Here, or each open transaction would take a second connection.
  await getPluginStates();
  const result = await prismadb.$transaction((db) => fn({ db, after }));
  for (const run of after) {
    try {
      await run();
    } catch (error) {
      console.error("[crmTransaction] after-commit step failed:", error);
    }
  }
  return result;
}

/** Runs `fn` now, or after the commit when the write is part of a transaction. */
export async function afterCommit(tx: CrmTx | undefined, fn: () => Promise<void>) {
  if (tx) tx.after.push(fn);
  else await fn();
}
