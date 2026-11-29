import { prismadb } from "@/lib/prisma";

type TxClient = Parameters<Parameters<typeof prismadb.$transaction>[0]>[0];

/**
 * One transaction several CRM service writes share. The services write their rows through `db`
 * and queue their audit rows, events and mails in `after`, which runs only once it has committed.
 */
export type CrmTx = { db: TxClient; after: (() => Promise<void>)[] };

export async function crmTransaction<T>(fn: (tx: CrmTx) => Promise<T>): Promise<T> {
  const after: CrmTx["after"] = [];
  const result = await prismadb.$transaction((db) => fn({ db, after }));
  for (const run of after) await run();
  return result;
}

/** Runs `fn` now, or after the commit when the write is part of a transaction. */
export async function afterCommit(tx: CrmTx | undefined, fn: () => Promise<void>) {
  if (tx) tx.after.push(fn);
  else await fn();
}
