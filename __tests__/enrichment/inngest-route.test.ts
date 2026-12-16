// Inngest runs a job, also one that another job invokes by name, only when the route serves it.
process.env.INNGEST_ID ??= "test";
const serve = jest.fn((_options: { functions: unknown[] }) => ({}));
jest.mock("inngest/next", () => ({ serve: (options: { functions: unknown[] }) => serve(options) }));
jest.mock("@/lib/auth", () => ({ auth: {} }));

import { globSync } from "node:fs";
import path from "node:path";
import "@/app/api/inngest/route";

it("serves every job in inngest/functions", () => {
  const files = globSync("inngest/functions/**/*.ts", { cwd: process.cwd() }).filter((file) => !file.includes("__tests__"));
  const jobs = files.flatMap((file) => Object.values(require(path.resolve(file)))).filter((value) => (value as object | null)?.constructor?.name === "InngestFunction");
  expect(jobs.length).toBeGreaterThan(20);
  const ids = (list: unknown[]) => list.map((job) => (job as { opts: { id: string } }).opts.id).sort();
  expect(ids(serve.mock.calls[0][0].functions)).toEqual(expect.arrayContaining(ids(jobs)));
});
