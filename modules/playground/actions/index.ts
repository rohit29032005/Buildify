"use server";

import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { currentUser } from "@/modules/auth/actions";
import { normalizeTemplateTree, ProjectValidationError } from "../lib/project-tree";
import type { SaveResult } from "../lib/save-types";
import { withDeadline } from "@/lib/deadline";
import { enforceUserRate, UsageLimitError } from "@/lib/usage-limits";
import { getStarterTemplate } from "@/lib/starter-templates";
import { ownerWrite } from "@/lib/active-owner";
import { recordEvent } from "@/lib/telemetry";

const validId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 128;
const validRevision = (value: unknown): value is string | null => value === null ||
  (typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value));

export async function getPlaygroundById(id: string) {
  const user = await currentUser();
  if (!user?.id || !validId(id)) return null;
  try {
    await enforceUserRate(user.id, "project-load", 60);
    const project = await withDeadline(db.playground.findFirst({
      where: { id, userId: user.id },
      select: { id: true, title: true, template: true, templateFiles: { select: { content: true, revision: true } } },
    }), 10_000);
    return project ? { ...project, starterFiles: project.templateFiles.length ? undefined : getStarterTemplate(project.template) } : null;
  } catch {
    throw new Error("Project could not be loaded. Please try again.");
  }
}

export async function SaveUpdatedCode(playgroundId: string, data: unknown, expectedRevision: string | null): Promise<SaveResult> {
  const started = Date.now();
  const result = await saveCode(playgroundId, data, expectedRevision);
  if (!result.success && (result.code === "UNAVAILABLE" || result.code === "CONFLICT")) recordEvent(result.code === "CONFLICT" ? "save_conflict" : "save_failed", { component: "playground", durationMs: Date.now() - started });
  return result;
}

async function saveCode(playgroundId: string, data: unknown, expectedRevision: string | null): Promise<SaveResult> {
  const user = await currentUser();
  if (!user?.id) return { success: false, code: "UNAUTHORIZED", message: "Please sign in again before saving." };
  if (!validId(playgroundId) || !validRevision(expectedRevision)) {
    return { success: false, code: "INVALID_INPUT", message: "Reload this project before saving." };
  }
  try { await enforceUserRate(user.id, "project-save", 120); }
  catch (error) { return { success: false, code: "UNAVAILABLE", message: error instanceof UsageLimitError ? "Saving is temporarily rate limited. Your draft is kept in this browser; retry shortly." : "Saving is temporarily unavailable. Keep this tab open and retry." }; }
  let content: string;
  try { content = JSON.stringify(normalizeTemplateTree(data)); }
  catch (error) {
    return { success: false, code: "INVALID_INPUT", message: error instanceof ProjectValidationError ? error.message : "Invalid project files." };
  }
  try {
    return await ownerWrite<SaveResult>(user.id, async (tx) => {
    const project = await tx.playground.findFirst({
      where: { id: playgroundId, userId: user.id },
      select: { id: true, templateFiles: { select: { id: true, revision: true } } },
    });
    if (!project) return { success: false, code: "NOT_FOUND", message: "Project not found." };
    const existing = project.templateFiles[0];
    const conflict: SaveResult = { success: false, code: "CONFLICT", message: "This project changed in another tab. Download your draft or reload the saved version." };
    if ((existing?.revision ?? null) !== expectedRevision) return conflict;
    const revision = randomUUID();
    if (existing) {
      const updated = await tx.templateFile.updateMany({
        where: {
          id: existing.id, playgroundId, playground: { userId: user.id },
          ...(expectedRevision === null
            ? { OR: [{ revision: null }, { revision: { isSet: false } }] }
            : { revision: expectedRevision }),
        },
        data: { content, revision },
      });
      if (updated.count !== 1) return conflict;
    } else {
      // The unique playgroundId handles simultaneous first saves. Connect also
      // verifies the parent owner inside the nested create operation.
      await tx.templateFile.create({ data: { content, revision, playground: { connect: { id: playgroundId, userId: user.id } } } });
    }
    return { success: true, revision };
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error.code === "P2002" || error.code === "P2034")) {
      return { success: false, code: "CONFLICT", message: "Another save completed first. Download your draft or reload the saved version." };
    }
    return { success: false, code: "UNAVAILABLE", message: "Your changes could not be saved. Keep this tab open and try again." };
  }
}
