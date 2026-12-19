import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export class UsageLimitError extends Error {
  constructor(message: string, public retryAfter = 60, public code = "RATE_LIMITED") { super(message); this.name = "UsageLimitError"; }
}
export const usageKey = (...parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
export function configuredLimit(name: string, fallback: number, maximum: number) {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) throw new Error("Usage limits are not configured correctly.");
  return parsed;
}
export const retryableTransaction = (error: unknown) => !!error && typeof error === "object" && "code" in error && (error.code === "P2034" || error.code === "P2002");

export async function usageTransaction<T>(work: (transaction: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await db.$transaction(work, { maxWait: 3000, timeout: 10_000 }); }
    catch (error) {
      if (error instanceof UsageLimitError || !retryableTransaction(error) || attempt === 2) throw error;
      // Allow the winning MongoDB transaction to commit before retrying. A
      // tight loop can exhaust every attempt while that write still holds its
      // document locks, even with only two concurrent requests.
      await new Promise((resolve) => setTimeout(resolve, 150 * (2 ** attempt) + Math.floor(Math.random() * 100)));
    }
  }
  throw new Error("Usage controls are temporarily unavailable.");
}

export async function takeQuota(tx: Prisma.TransactionClient, scope: string, principal: string, windowMs: number, limit: number, now: number, message = "Too many requests. Please try again later.") {
  const start = Math.floor(now / windowMs) * windowMs;
  const id = usageKey(scope, principal, start);
  await tx.usageBucket.upsert({ where: { id }, create: { id, count: 0, expiresAt: new Date(start + windowMs + 86_400_000) }, update: {} });
  const result = await tx.usageBucket.updateMany({ where: { id, count: { lt: limit } }, data: { count: { increment: 1 } } });
  if (result.count !== 1) throw new UsageLimitError(message, Math.max(1, Math.ceil((start + windowMs - now) / 1000)));
}

export async function enforceUserRate(userId: string, operation: string, limit: number) {
  await usageTransaction((tx) => takeQuota(tx, operation, userId, 60_000, limit, Date.now()));
}
