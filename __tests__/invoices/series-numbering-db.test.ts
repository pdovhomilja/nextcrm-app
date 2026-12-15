/** Needs a real Postgres (CI integration job): DATABASE_URL must point to a migrated database. */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: { id: "admin" } })) }));

import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prismadb } from "@/lib/prisma";
import { consumeNextNumber } from "@/lib/invoices/numbering";
import { POST } from "@/app/api/admin/invoices/series/route";
import { PATCH } from "@/app/api/admin/invoices/series/[id]/route";

const NAME = `numbering-${randomUUID()}`;

beforeAll(() => {
  jest.spyOn(prismadb.users, "findUnique").mockResolvedValue({ id: "admin", role: "admin" } as never);
});

afterAll(async () => {
  await prismadb.invoice_Series.deleteMany({ where: { name: NAME } });
  await prismadb.$disconnect();
});

type SeriesData = { prefixTemplate: string; resetPolicy: string; counter?: number; currentYear?: number; currentMonth?: number };
const addSeries = (data: SeriesData) => prismadb.invoice_Series.create({ data: { name: NAME, ...data } });

// Other suites issue INV-… invoices in the same database, and a taken number is skipped
const TAG = `${randomUUID().slice(0, 8)}:`;
const addTagged = (data: SeriesData) => addSeries({ ...data, prefixTemplate: TAG + data.prefixTemplate });

/** The number an invoice issued at this moment (UTC) gets. */
const issueAt = async (seriesId: string, at: string) =>
  (await prismadb.$transaction((tx) => consumeNextNumber(tx, seriesId, new Date(at)), { isolationLevel: "Serializable" })).number.replace(TAG, "");

const issueAll = async (seriesId: string, moments: string[]) => {
  const numbers: string[] = [];
  for (const at of moments) numbers.push(await issueAt(seriesId, at));
  return numbers;
};

describe("the next number of an invoice series", () => {
  it("writes the month with two digits", async () => {
    const { id } = await addTagged({ prefixTemplate: "INV-{YYYY}-{MM}-{####}", resetPolicy: "NEVER" });
    expect(await issueAll(id, ["2026-03-05T10:00:00Z", "2026-11-05T10:00:00Z"])).toEqual(["INV-2026-03-0001", "INV-2026-11-0002"]);
  });

  it("restarts a monthly series each month, also in the same month of the next year", async () => {
    const { id } = await addTagged({ prefixTemplate: "{YYYY}{MM}/{###}", resetPolicy: "MONTHLY" });
    expect(await issueAll(id, [
      "2026-11-30T12:00:00Z", "2026-11-30T23:59:59.999Z", "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z", "2027-12-02T00:00:00Z",
    ])).toEqual(["202611/001", "202611/002", "202612/001", "202612/002", "202712/001"]);
  });

  it("counts months and years in UTC", async () => {
    const { id } = await addTagged({ prefixTemplate: "{YYYY}-{MM}-{#}", resetPolicy: "MONTHLY" });
    // Half past midnight on 1 January in Prague
    expect(await issueAt(id, "2027-01-01T00:30:00+01:00")).toBe("2026-12-1");
  });

  it("goes on counting in a yearly series that existed before, and restarts it in the new year", async () => {
    const { id } = await addTagged({ prefixTemplate: "INV-{YYYY}-{####}", resetPolicy: "YEARLY", counter: 41, currentYear: 2026 });
    expect(await issueAll(id, ["2026-12-14T10:00:00Z", "2026-12-15T10:00:00Z", "2027-01-02T10:00:00Z"])).toEqual([
      "INV-2026-0042", "INV-2026-0043", "INV-2027-0001",
    ]);
  });

  it("goes on counting this month when the month of the last number is not known", async () => {
    const { id } = await addTagged({ prefixTemplate: "INV-{YYYY}-{MM}-{####}", resetPolicy: "MONTHLY", counter: 7, currentYear: 2026 });
    expect(await issueAll(id, ["2026-12-14T10:00:00Z", "2026-12-15T10:00:00Z", "2027-01-02T10:00:00Z"])).toEqual([
      "INV-2026-12-0008", "INV-2026-12-0009", "INV-2027-01-0001",
    ]);
  });

  it.each([
    ["a monthly series without the month", "INV-{YYYY}-{###}", "MONTHLY", ["INV-2026-001", "INV-2026-002", "INV-2027-003"]],
    ["a yearly series without the year", "INV-{###}", "YEARLY", ["INV-001", "INV-002", "INV-003"]],
    ["a series without a running number", "INV-{YYYY}-", "YEARLY", ["INV-2026-1", "INV-2026-2", "INV-2027-1"]],
  ])("never repeats a number in %s", async (_name, prefixTemplate, resetPolicy, expected) => {
    const { id } = await addTagged({ prefixTemplate, resetPolicy });
    expect(await issueAll(id, ["2026-11-14T10:00:00Z", "2026-12-14T10:00:00Z", "2027-01-14T10:00:00Z"])).toEqual(expected);
  });

  it("never gives one number to two invoices issued at the same moment around the turn of the year", async () => {
    const { id } = await addTagged({ prefixTemplate: "INV-{YYYY}-{MM}-{####}", resetPolicy: "MONTHLY", counter: 9, currentYear: 2026, currentMonth: 12 });
    const moments = ["2026-12-31T23:59:59.999Z", "2027-01-01T00:00:00Z", "2027-01-01T00:00:00Z", "2027-01-01T00:00:00.001Z"];
    const results = await Promise.allSettled(moments.map((at) => issueAt(id, at)));
    const numbers = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    expect(numbers.length).toBeGreaterThan(0);
    expect(new Set(numbers).size).toBe(numbers.length);
    // Whoever lost the race took no number: the next one follows on
    const { counter } = await prismadb.invoice_Series.findUniqueOrThrow({ where: { id } });
    expect(await issueAt(id, "2027-01-01T00:00:01Z")).toBe(numbers.some((n) => n.startsWith("INV-2027")) ? `INV-2027-01-000${counter + 1}` : "INV-2027-01-0001");
  });

  it("does not go back to December when another invoice started January while this one waited", async () => {
    const { id } = await addTagged({ prefixTemplate: "INV-{YYYY}-{MM}-{####}", resetPolicy: "MONTHLY", counter: 9, currentYear: 2026, currentMonth: 12 });
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "setTimeout", "setInterval", "clearTimeout", "clearInterval", "clearImmediate", "queueMicrotask", "performance", "hrtime"], now: new Date("2026-12-31T23:59:59.999Z") });
    try {
      const series = {
        findUniqueOrThrow: async (args: { where: { id: string } }) => {
          jest.setSystemTime(new Date("2027-01-01T00:00:00.010Z"));
          await issueAt(id, "2027-01-01T00:00:00Z");
          return prismadb.invoice_Series.findUniqueOrThrow(args);
        },
        update: prismadb.invoice_Series.update,
      };
      const invoices = { findMany: async () => [] };
      expect((await consumeNextNumber({ invoice_Series: series, invoices } as never, id)).number).toBe(`${TAG}INV-2027-01-0002`);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("saving an invoice series", () => {
  const request = (body: object) => new NextRequest("http://localhost/api/admin/invoices/series", { method: "POST", body: JSON.stringify(body) });
  const create = (body: object) => POST(request({ name: NAME, ...body }));
  const edit = (id: string, body: object) => PATCH(request(body), { params: Promise.resolve({ id }) });

  const REFUSED = [
    ["INV-{YYYY}-", "YEARLY", "templateNoNumber"],
    ["INV-{YYYY}-", "NEVER", "templateNoNumber"],
    ["INV-{####}", "YEARLY", "templateNoYear"],
    ["INV-{YYYY}-{####}", "MONTHLY", "templateNoMonth"],
    ["INV-{MM}-{####}", "MONTHLY", "templateNoMonth"],
  ] as const;

  it.each(REFUSED)("refuses a new series %s with the reset %s", async (prefixTemplate, resetPolicy, error) => {
    const res = await create({ prefixTemplate, resetPolicy });
    expect([res.status, await res.json()]).toEqual([400, { error }]);
  });

  it("checks a new series without a reset policy as a yearly one", async () => {
    expect((await create({ prefixTemplate: "INV-{####}" })).status).toBe(400);
    expect((await create({ prefixTemplate: "INV-{YYYY}-{####}" })).status).toBe(201);
  });

  it.each(REFUSED)("refuses to change a series to %s with the reset %s", async (prefixTemplate, resetPolicy, error) => {
    const { id } = await addSeries({ prefixTemplate: "A-{####}", resetPolicy: "NEVER" });
    const res = await edit(id, { prefixTemplate, resetPolicy });
    expect([res.status, await res.json()]).toEqual([400, { error }]);
    expect(await prismadb.invoice_Series.findUnique({ where: { id } })).toMatchObject({ prefixTemplate: "A-{####}", resetPolicy: "NEVER" });
  });

  it("checks a changed reset policy against the stored template", async () => {
    const { id } = await addSeries({ prefixTemplate: "A-{####}", resetPolicy: "NEVER" });
    expect((await edit(id, { resetPolicy: "YEARLY" })).status).toBe(400);
  });

  it("still saves the other fields of an older series that breaks the rule", async () => {
    const { id } = await addSeries({ prefixTemplate: "INV-{YYYY}-", resetPolicy: "MONTHLY" });
    const res = await edit(id, { name: NAME, prefixTemplate: "INV-{YYYY}-", resetPolicy: "MONTHLY", isDefault: false, active: false });
    expect(res.status).toBe(200);
    expect(await prismadb.invoice_Series.findUnique({ where: { id } })).toMatchObject({ active: false });
  });
});
