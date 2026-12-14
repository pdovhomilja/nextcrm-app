/** Inngest's step for job tests (createFunction is mocked to return the handler): invoke runs the other job's handler. */
export const fakeStep = (sendEvent: (...args: unknown[]) => unknown = () => undefined) => {
  const step = {
    run: async (_id: string, fn: () => unknown) => fn(),
    invoke: async (_id: string, { function: fn, data }: { function: unknown; data: unknown }) =>
      (fn as (ctx: unknown) => Promise<unknown>)({ event: { data }, step }),
    sendEvent,
  };
  return step;
};

/** A mocked database in which the checks before the agent starts find nothing against it. */
export const letAgentStart = <T extends { crm_Targets: { findUnique: (...args: never[]) => unknown } }>(prismadb: T) => {
  const db = prismadb as unknown as Record<string, Record<string, unknown>>;
  db.users = { findFirst: async () => ({ id: "u1" }) };
  db.crm_Targets.findFirst = (...args: unknown[]) => (db.crm_Targets.findUnique as (...a: unknown[]) => unknown)(...args);
  db.crm_Target_Enrichment.findUnique = async () => ({ createdAt: new Date() });
  db.crm_Target_Contact.findFirst = async () => ({ enrichStatus: "RUNNING" });
  db.crm_Target_Contact.updateMany = async () => ({ count: 1 });
  return Object.assign(prismadb, { $queryRaw: async () => [], $transaction: (fn: (tx: T) => unknown) => fn(prismadb) });
};
