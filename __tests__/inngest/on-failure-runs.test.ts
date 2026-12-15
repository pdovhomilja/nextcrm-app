/** @jest-environment node */
// Inngest calls a failure handler through the endpoint with its own event, which Inngest SDK 4.0.2 refused:
// no `onFailure` in the app ever ran. Calling the handler directly cannot show that.
import { Inngest } from "inngest";
import { serve } from "inngest/next";
import { NextRequest } from "next/server";

it("runs the onFailure of a job when Inngest reports that the job failed", async () => {
  const onFailure = jest.fn();
  const client = new Inngest({ id: "crm", isDev: true });
  const job = client.createFunction({ id: "job", triggers: [{ event: "job/start" }], onFailure }, async () => {});
  const event = {
    name: "inngest/function.failed",
    data: { function_id: "crm-job", run_id: "1", error: { name: "Error", message: "boom" }, event: { name: "job/start", data: { id: "7" } } },
  };
  const res = await serve({ client, functions: [job] }).POST(
    new NextRequest("http://localhost/api/inngest?fnId=crm-job-failure&stepId=step", {
      method: "POST",
      body: JSON.stringify({ version: 2, event, events: [event], steps: {}, ctx: { run_id: "2", attempt: 0, stack: { stack: [], current: 0 } } }),
    }),
    {}
  );
  expect({ status: res.status, calls: onFailure.mock.calls.length }).toEqual({ status: 200, calls: 1 });
  expect(onFailure.mock.calls[0][0].event.data.event.data).toEqual({ id: "7" });
});
