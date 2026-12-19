import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { configuredLimit, takeQuota, UsageLimitError, usageKey, usageTransaction } from "./usage-limits";
import { lockActiveOwner } from "./active-owner";

export interface GeneratedProjectChanges { summary: string; changes: { path: string; content: string }[]; }
interface Ticket { id: string; token: string; userLease: string; globalLease: string; }
const LEASE_MS = 120_000;
const CACHE_MS = 10 * 60_000;

async function lease(tx: Prisma.TransactionClient, id: string, token: string, now: number) {
  await tx.resourceLease.upsert({ where: { id }, create: { id, token: "", expiresAt: new Date(0) }, update: {} });
  const result = await tx.resourceLease.updateMany({ where: { id, expiresAt: { lte: new Date(now) } }, data: { token, expiresAt: new Date(now + LEASE_MS) } });
  return result.count === 1;
}

// Only normalized, authorized requests reach this function. The request hash
// includes owner, project, model, prompt and every file; no cross-user cache.
export async function admitAiGeneration(userId: string, projectId: string, model: string, prompt: string, files: { path: string; content: string }[], generationId?: string): Promise<{ cached: GeneratedProjectChanges } | { ticket: Ticket }> {
  const id = usageKey("ai-generation-v1", userId, projectId, model, prompt, [...files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0), generationId ?? "legacy");
  const token = randomUUID();
  const userDaily = configuredLimit("AI_MAX_REQUESTS_PER_USER_PER_DAY", 20, 2000);
  const globalDaily = configuredLimit("AI_MAX_REQUESTS_PER_DAY", 200, 10_000);
  const concurrency = configuredLimit("AI_MAX_CONCURRENT_REQUESTS", 3, 10);
  return usageTransaction(async (tx) => {
    await lockActiveOwner(tx, userId);
    const now = Date.now();
    const previous = await tx.aiGeneration.findUnique({ where: { id } });
    if (previous && (previous.userId !== userId || previous.playgroundId !== projectId)) throw new Error("Invalid generation scope.");
    if (previous?.status === "complete" && previous.result && previous.expiresAt.getTime() > now) {
      return { cached: JSON.parse(previous.result) as GeneratedProjectChanges };
    }
    if (previous?.status === "pending" && previous.leaseUntil.getTime() > now) throw new UsageLimitError("This generation is already running. Wait before trying again.", 3, "IN_PROGRESS");
    const userLease = usageKey("ai-user-lease", userId);
    if (!await lease(tx, userLease, token, now)) throw new UsageLimitError("Your previous generation is still running. Please wait.", 3, "IN_PROGRESS");
    let globalLease: string | null = null;
    for (let slot = 0; slot < concurrency; slot++) {
      const candidate = usageKey("ai-global-lease", slot);
      if (await lease(tx, candidate, token, now)) { globalLease = candidate; break; }
    }
    if (!globalLease) throw new UsageLimitError("AI generation is busy. Please try again shortly.", 3, "BUSY");
    await takeQuota(tx, "ai-user-minute", userId, 60_000, 3, now);
    await takeQuota(tx, "ai-global-minute", "global", 60_000, 10, now, "AI generation is busy. Please try again shortly.");
    await takeQuota(tx, "ai-user-day", userId, 86_400_000, userDaily, now, "Your daily AI allowance has been reached. You can continue editing and saving without AI.");
    await takeQuota(tx, "ai-global-day", "global", 86_400_000, globalDaily, now, "The daily AI allowance has been reached. You can continue editing and saving without AI.");
    const data = { userId, status: "pending", token, leaseUntil: new Date(now + LEASE_MS), expiresAt: new Date(now + CACHE_MS), result: null };
    if (previous) await tx.aiGeneration.update({ where: { id }, data });
    else await tx.aiGeneration.create({ data: { id, ...data, playground: { connect: { id: projectId, userId } } } });
    return { ticket: { id, token, userLease, globalLease } };
  });
}

export async function completeAiGeneration(ticket: Ticket, result: GeneratedProjectChanges) {
  await db.aiGeneration.updateMany({ where: { id: ticket.id, token: ticket.token, status: "pending" },
    data: { status: "complete", result: JSON.stringify(result), expiresAt: new Date(Date.now() + CACHE_MS) } });
}

export async function releaseAiGeneration(ticket: Ticket) {
  // Failed/unknown provider outcomes remain charged: a dropped response may
  // still have incurred provider cost. Leases also expire after a process crash.
  await usageTransaction(async (tx) => {
    await tx.aiGeneration.updateMany({ where: { id: ticket.id, token: ticket.token, status: "pending" }, data: { status: "failed", leaseUntil: new Date(0) } });
    await tx.resourceLease.updateMany({ where: { id: { in: [ticket.userLease, ticket.globalLease] }, token: ticket.token }, data: { expiresAt: new Date(0) } });
  });
}
