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
