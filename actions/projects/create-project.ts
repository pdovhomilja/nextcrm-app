"use server";
import { prismadb } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { requireAuthenticated, boardReadScopeWhere, AuthenticationError } from "@/lib/authz";
import { isUuidString } from "@/lib/authz/ids";

// Tasks.tags is free-form JSON: only a list of plain labels is copied.
const isLabelList = (tags: unknown): tags is string[] =>
  Array.isArray(tags) && tags.every((tag) => typeof tag === "string");

export const createProject = async (data: {
  title: string;
  description: string;
  visibility: string;
  templateId?: string;
}) => {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return { error: "Unauthorized" };
    throw e;
  }

  const { title, description, visibility, templateId } = data;
  if (!title) return { error: "Missing project name" };
  if (!description) return { error: "Missing project description" };

  try {
    const template = isUuidString(templateId)
      ? await prismadb.boards.findFirst({
          where: { id: templateId, isTemplate: true, ...boardReadScopeWhere(user) },
          select: { sections: { include: { tasks: true } } },
        })
      : null;
    if (templateId && !template) return { error: "Not found" };

    const boardsCount = await prismadb.boards.count();

    const newBoard = await prismadb.boards.create({
      data: {
        v: 0,
        user: user.id,
        title,
        description,
        position: boardsCount > 0 ? boardsCount : 0,
        visibility,
        sharedWith: [user.id],
        createdBy: user.id,
        // Nested, so the project and its copied sections and tasks are written in one transaction.
        sections: template
          ? {
              create: template.sections.map((section) => ({
                v: 0,
                title: section.title,
                position: section.position,
                tasks: {
                  createMany: {
                    data: section.tasks.map((task) => ({
                      v: 0,
                      title: task.title,
                      content: task.content,
                      priority: task.priority,
                      position: task.position,
                      tags: isLabelList(task.tags) ? task.tags : undefined,
                      dueDateAt: null, // the column defaults to now()
                      createdBy: user.id,
                      taskStatus: "ACTIVE" as const,
                    })),
                  },
                },
              })),
            }
          : undefined,
      },
    });

    if (!template) {
      await prismadb.sections.create({
        data: {
          v: 0,
          board: newBoard.id,
          title: "Backlog",
          position: 0,
        },
      });
    }

    revalidatePath("/[locale]/(routes)/projects", "page");
    return { data: newBoard };
  } catch (error) {
    console.log("[CREATE_PROJECT]", error);
    return { error: "Failed to create project" };
  }
};
