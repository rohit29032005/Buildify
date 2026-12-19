"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { currentUser } from "@/modules/auth/actions";
import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { parseSavedTemplate } from "@/modules/playground/lib/project-tree";
import type { Prisma } from "@prisma/client";
import { withDeadline } from "@/lib/deadline";
import { configuredLimit, enforceUserRate, takeQuota, UsageLimitError, usageKey, usageTransaction } from "@/lib/usage-limits";
import { decodeProjectCursor, encodeProjectCursor, PROJECT_PAGE_SIZE } from "../lib/pagination";
import { lockActiveOwner, ownerWrite } from "@/lib/active-owner";

const projectIdSchema = z.string().min(1).max(128);
const projectDetailsSchema = z.object({
  title: z.string().min(1).max(4096),
  description: z.string().max(16_384),
}).strict();
const projectCreationSchema = projectDetailsSchema.extend({
  description: z.string().max(16_384).optional(),
  template: z.enum(["REACT", "NEXTJS", "EXPRESS", "VUE", "HONO", "ANGULAR"]),
  requestId: z.string().uuid().optional(),
});

async function createProjectOnce(data: Prisma.PlaygroundUncheckedCreateInput, requestId?: string) {
  if (requestId) {
    const existing = await db.playground.findUnique({ where: { id: requestId, userId: data.userId } });
    if (existing) return existing;
  }
  try {
    return await usageTransaction(async (tx) => {
      if (requestId) {
        const existing = await tx.playground.findUnique({ where: { id: requestId, userId: data.userId } });
        if (existing) return existing;
      }
      // A real write to the owner document prevents write skew when two
      // creations both observe the last remaining project slot.
      await lockActiveOwner(tx, data.userId);
      const capacityKey = usageKey("project-capacity");
      const capacityToken = randomUUID();
      await tx.resourceLease.upsert({ where: { id: capacityKey }, create: { id: capacityKey, token: capacityToken, expiresAt: new Date("2100-01-01T00:00:00.000Z") }, update: { token: capacityToken } });
      await takeQuota(tx, "project-create", data.userId, 60_000, 10, Date.now());
      await takeQuota(tx, "project-create-day", "global", 86_400_000, configuredLimit("MAX_NEW_PROJECTS_PER_DAY", 100, 50_000), Date.now(), "The daily project creation allowance has been reached. Existing projects remain available.");
      const maximum = configuredLimit("MAX_PROJECTS_PER_USER", 100, 5000);
      if (await tx.playground.count({ where: { userId: data.userId } }) >= maximum) throw new UsageLimitError("Your project limit has been reached. Delete an unused project before creating another.", 60, "PROJECT_LIMIT");
      const totalMaximum = configuredLimit("MAX_TOTAL_PROJECTS", 500, 50_000);
      if (await tx.playground.count({ where: {}, take: totalMaximum }) >= totalMaximum) throw new UsageLimitError("Project capacity has been reached. Existing projects remain available; please contact the site owner.", 60, "PROJECT_LIMIT");
      return tx.playground.create({ data: { ...data, ...(requestId ? { id: requestId } : {}) } });
    });
  }
  catch (error) {
    if (error instanceof UsageLimitError) throw error;
    if (requestId && error && typeof error === "object" && "code" in error && (error.code === "P2002" || error.code === "P2034")) {
      const existing = await db.playground.findUnique({ where: { id: requestId, userId: data.userId } });
      if (existing) return existing;
    }
    throw new Error("The project could not be created. Retry the same request or refresh your dashboard to check its status.");
  }
}

async function requireUserId() {
  const user = await currentUser();
  if (typeof user?.id !== "string" || !user.id.trim()) {
    throw new Error("You must be signed in to manage playgrounds");
  }
  return user.id;
}

export const toggleStarMarked = async (
  playgroundId: string,
  isChecked: boolean
) => {
  const userId = await requireUserId();
  const id = projectIdSchema.parse(playgroundId);
  const checked = z.boolean().parse(isChecked);

  try {
    await enforceUserRate(userId, "project-metadata", 60);
    const found = await ownerWrite(userId, async (tx) => {
    const playground = await tx.playground.findUnique({
      where: { id, userId },
      select: { id: true },
    });
    if (!playground) {
      return false;
    }

    if (checked) {
      await tx.starMark.upsert({
        where: { userId_playgroundId: { userId, playgroundId: id } },
        create: { userId, playgroundId: id, isMarked: true },
        update: { isMarked: true },
      });
    } else {
      await tx.starMark.deleteMany({ where: { userId, playgroundId: id } });
    }
    return true;
    });
    if (!found) return { success: false, error: "Playground not found" };

    revalidatePath("/dashboard");
    return { success: true, isMarked: checked };
  } catch {
    return { success: false, error: "Failed to update favourite" };
  }
};

export const getPlaygroundPage = async (cursor?: string) => {
  const user = await currentUser();
  if (typeof user?.id !== "string" || !user.id.trim()) throw new Error("You must be signed in to manage playgrounds");
  const after = decodeProjectCursor(cursor);
  await enforceUserRate(user.id, "project-list", 60);
  const rows = await withDeadline(db.playground.findMany({
    where: { userId: user.id, ...(after ? { OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PROJECT_PAGE_SIZE + 1,
    select: {
      id: true, title: true, description: true, template: true, createdAt: true, updatedAt: true, userId: true,
      Starmark: {
        where: { userId: user.id },
        select: { isMarked: true },
      },
    },
  }), 10_000);
  const owner = { id: user.id, name: user.name ?? "User", image: user.image ?? "" };
  const items = rows.slice(0, PROJECT_PAGE_SIZE).map((row) => ({ ...row, description: row.description ?? "", user: owner }));
  return { items, nextCursor: rows.length > PROJECT_PAGE_SIZE ? encodeProjectCursor(rows[PROJECT_PAGE_SIZE - 1]) : null };
};

// Preserve the old array-shaped action while bounding its work. The dashboard
// uses the explicit page action to make every project reachable.
export const getAllPlaygroundForUser = async () => (await getPlaygroundPage()).items;

export const createPlayground = async (data: {
  title: string;
  template: "REACT" | "NEXTJS" | "EXPRESS" | "VUE" | "HONO" | "ANGULAR";
  description?: string;
  requestId?: string;
}) => {
  const userId = await requireUserId();
  const { title, description, template, requestId } = projectCreationSchema.parse(data);

  try {
    const project = await createProjectOnce({ title, description, template, userId }, requestId);
    revalidatePath("/dashboard");
    return project;
  } catch (error) { if (error instanceof UsageLimitError) return { error: error.message }; throw error; }
};

export const deleteProjectById = async (id: string) => {
  const userId = await requireUserId();
  const projectId = projectIdSchema.parse(id);
  await enforceUserRate(userId, "project-metadata", 60);

  // The owner condition is part of the write, not a separate preflight check.
  await ownerWrite(userId, (tx) => tx.playground.delete({ where: { id: projectId, userId } }));
  revalidatePath("/dashboard");
};

export const editProjectById = async (
  id: string,
  data: { title: string; description: string }
) => {
  const userId = await requireUserId();
  const projectId = projectIdSchema.parse(id);
  const { title, description } = projectDetailsSchema.parse(data);
  await enforceUserRate(userId, "project-metadata", 60);

  await ownerWrite(userId, (tx) => tx.playground.update({
    where: { id: projectId, userId },
    data: { title, description },
  }));
  revalidatePath("/dashboard");
};

export const duplicateProjectById = async (id: string, requestId?: string) => {
  const userId = await requireUserId();
  const projectId = projectIdSchema.parse(id);
  const operationId = z.string().uuid().optional().parse(requestId);
  if (operationId) {
    const existing = await db.playground.findUnique({ where: { id: operationId, userId } });
    if (existing) { revalidatePath("/dashboard"); return existing; }
  }

  const originalPlayground = await db.playground.findUnique({
    where: { id: projectId, userId },
    select: { title: true, description: true, template: true, templateFiles: { select: { content: true } } },
  });
  if (!originalPlayground) {
    throw new Error("Playground not found");
  }
  const saved = originalPlayground.templateFiles[0];
  const content = saved ? JSON.stringify(parseSavedTemplate(saved.content)) : undefined;

  try {
  const duplicatedPlayground = await createProjectOnce({
      title: `${originalPlayground.title} (Copy)`,
      description: originalPlayground.description,
      template: originalPlayground.template,
      userId,
      ...(content !== undefined ? {
        templateFiles: { create: { content, revision: randomUUID() } },
      } : {}),
  }, operationId);

  revalidatePath("/dashboard");
  return duplicatedPlayground;
  } catch (error) { if (error instanceof UsageLimitError) return { error: error.message }; throw error; }
};
