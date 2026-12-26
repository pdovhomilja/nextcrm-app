/**
 * Project templates against a real Postgres: who may mark a project as a template, what a project created from one
 * gets, and which templates are refused. DB-backed: CI runs it in the integration job.
 *
 * Fixture: owner and rep (role user), manager. Every project belongs to owner; rep reads only the public ones.
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { getSession } from "@/lib/auth-server";
import { createProject } from "@/actions/projects/create-project";
import { updateProject } from "@/actions/projects/update-project";

const tag = randomUUID().slice(0, 8);
const U = { owner: randomUUID(), rep: randomUUID(), manager: randomUUID() };
const ids = Object.values(U);
const as = (who: keyof typeof U) => (getSession as jest.Mock).mockResolvedValue({ user: { id: U[who] } });

const input = { title: `New-${tag}`, description: "From the dialog", visibility: "private" };
const addProject = async (data: object = {}) =>
  (await prismadb.boards.create({
    data: { v: 0, title: `P-${tag}`, description: "x", user: U.owner, createdBy: U.owner, visibility: "private", ...data },
  })).id;
const project = (id: string) =>
  prismadb.boards.findUniqueOrThrow({
    where: { id },
    include: {
      watchers: true,
      sections: {
        orderBy: { position: "asc" },
        include: { tasks: { orderBy: { position: "asc" }, include: { comments: true, documents: true } } },
      },
    },
  });
const create = async (templateId?: string) => {
  const res = await createProject({ ...input, templateId });
  if (!res.data) throw new Error(res.error);
  return project(res.data.id);
};
const rowCounts = () =>
  Promise.all([
    prismadb.boards.count({ where: { user: { in: ids } } }),
    prismadb.sections.count({ where: { board_relation: { user: { in: ids } } } }),
    prismadb.tasks.count({ where: { assigned_section: { board_relation: { user: { in: ids } } } } }),
  ]);

beforeAll(async () => {
  await prismadb.users.createMany({
    data: Object.entries(U).map(([k, id]) => ({
      id, email: `${k}-${tag}@templates.test`, name: k, role: k === "manager" ? ("manager" as const) : ("user" as const), userStatus: "ACTIVE" as const,
    })),
  });
});

beforeEach(() => as("owner"));

afterAll(async () => {
  const inFixture = { assigned_section: { board_relation: { user: { in: ids } } } };
  await prismadb.tasksComments.deleteMany({ where: { user: { in: ids } } });
  await prismadb.documents.deleteMany({ where: { created_by_user: { in: ids } } });
  await prismadb.tasks.deleteMany({ where: inFixture });
  await prismadb.sections.deleteMany({ where: { board_relation: { user: { in: ids } } } });
  await prismadb.boardWatchers.deleteMany({ where: { user_id: { in: ids } } });
  await prismadb.boards.deleteMany({ where: { user: { in: ids } } });
  await prismadb.users.deleteMany({ where: { id: { in: ids } } });
  await prismadb.$disconnect();
});

describe("marking a project as a template", () => {
  it("the owner marks and unmarks it; an edit without the field keeps the mark", async () => {
    const id = await addProject();
    expect((await project(id)).isTemplate).toBe(false);
    expect(await updateProject({ id, ...input, isTemplate: true })).toEqual({ success: true });
    expect((await project(id)).isTemplate).toBe(true);
    expect(await updateProject({ id, ...input })).toEqual({ success: true });
    expect((await project(id)).isTemplate).toBe(true);
    expect(await updateProject({ id, ...input, isTemplate: false })).toEqual({ success: true });
    expect((await project(id)).isTemplate).toBe(false);
  });

  it("a manager may, a user who only reads the project may not", async () => {
    const id = await addProject({ visibility: "public" });
    as("rep");
    expect(await updateProject({ id, ...input, isTemplate: true })).toEqual({ error: "Forbidden" });
    expect((await project(id)).isTemplate).toBe(false);
    as("manager");
    expect(await updateProject({ id, ...input, isTemplate: true })).toEqual({ success: true });
    expect((await project(id)).isTemplate).toBe(true);
  });
});

describe("creating a project", () => {
  it("copies the sections and tasks of a template, and nothing personal", async () => {
    const templateId = await addProject({ visibility: "public", isTemplate: true, sharedWith: [U.manager], icon: "rocket" });
    await prismadb.boardWatchers.create({ data: { board_id: templateId, user_id: U.manager } });
    // Written last section first, so only the position gives the order.
    const [done, todo] = [randomUUID(), randomUUID()];
    await prismadb.sections.create({ data: { id: done, v: 0, board: templateId, title: "Done", position: 1 } });
    await prismadb.sections.create({ data: { id: todo, v: 0, board: templateId, title: "To do", position: 0 } });
    const personal = { v: 0, user: U.manager, createdBy: U.owner, updatedBy: U.owner, likes: 5, taskStatus: "COMPLETE" as const, dueDateAt: new Date("2020-01-01") };
    const kickoff = randomUUID();
    await prismadb.tasks.createMany({
      data: [
        { ...personal, section: todo, title: "Invite the team", priority: "low", position: 1, tags: [{ label: "x", user: U.manager }] },
        { ...personal, id: kickoff, section: todo, title: "Kick-off", content: "Agenda", priority: "high", position: 0, tags: ["start", "call"] },
        { ...personal, section: done, title: "Sign", priority: "critical", position: 0 },
      ],
    });
    await prismadb.tasksComments.create({ data: { v: 0, task: kickoff, user: U.owner, comment: "Internal" } });
    await prismadb.documents.create({
      data: {
        document_name: "Brief", document_file_mimeType: "text/plain", document_file_url: "x", created_by_user: U.owner,
        tasks: { create: { task_id: kickoff } },
      },
    });
    const before = await project(templateId);

    as("rep");
    const copy = await create(templateId);

    expect(copy).toMatchObject({ ...input, user: U.rep, createdBy: U.rep, sharedWith: [U.rep], watchers: [], isTemplate: false, icon: null });
    const cleared = {
      user: null, createdBy: U.rep, updatedBy: null, dueDateAt: null, likes: BigInt(0), taskStatus: "ACTIVE", comments: [], documents: [],
    };
    expect(copy.sections).toMatchObject([
      {
        title: "To do", position: BigInt(0),
        tasks: [
          { ...cleared, title: "Kick-off", content: "Agenda", priority: "high", position: BigInt(0), tags: ["start", "call"] },
          { ...cleared, title: "Invite the team", content: null, priority: "low", position: BigInt(1), tags: null },
        ],
      },
      { title: "Done", position: BigInt(1), tasks: [{ ...cleared, title: "Sign", priority: "critical", tags: null }] },
    ]);
    expect(await project(templateId)).toEqual(before);
  });

  it("without a template starts with one empty Backlog section", async () => {
    const created = await create();
    expect(created).toMatchObject({ ...input, user: U.owner, createdBy: U.owner, sharedWith: [U.owner], isTemplate: false });
    expect(created.sections).toMatchObject([{ title: "Backlog", position: BigInt(0), tasks: [] }]);
  });

  it("refuses a template that is private to others, not a template, deleted, or not an id, and writes nothing", async () => {
    const refused = {
      private: await addProject({ isTemplate: true }),
      notTemplate: await addProject({ visibility: "public" }),
      deleted: await addProject({ visibility: "public", isTemplate: true, deletedAt: new Date() }),
      missing: randomUUID(),
      malformed: "nope",
      filter: { not: randomUUID() } as never,
    };
    as("rep");
    const before = await rowCounts();
    for (const [name, templateId] of Object.entries(refused)) {
      expect([name, await createProject({ ...input, templateId })]).toEqual([name, { error: "Not found" }]);
    }
    as("manager");
    expect(await createProject({ ...input, templateId: refused.deleted })).toEqual({ error: "Not found" });
    expect(await rowCounts()).toEqual(before);
  });

  it("writes nothing when a task cannot be copied", async () => {
    const templateId = await addProject({ isTemplate: true });
    const section = await prismadb.sections.create({ data: { v: 0, board: templateId, title: "S", position: 0 } });
    await prismadb.tasks.create({ data: { v: 0, section: section.id, title: `boom-${tag}`, priority: "low", position: 0 } });
    const before = await rowCounts();
    // NOT VALID leaves the template's own task alone and refuses the copy.
    await prismadb.$executeRawUnsafe(`ALTER TABLE "Tasks" ADD CONSTRAINT "boom_${tag}" CHECK (title <> 'boom-${tag}') NOT VALID`);
    try {
      expect(await createProject({ ...input, templateId })).toEqual({ error: "Failed to create project" });
    } finally {
      await prismadb.$executeRawUnsafe(`ALTER TABLE "Tasks" DROP CONSTRAINT "boom_${tag}"`);
    }
    expect(await rowCounts()).toEqual(before);
  });
});
