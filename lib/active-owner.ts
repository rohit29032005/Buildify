import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { usageTransaction } from "./usage-limits";

// Owner writes contend with account deletion/linking, so a request authorized
// before deletion cannot create a new child after the deletion commits.
export async function lockActiveOwner(tx: Prisma.TransactionClient, userId: string) {
  await tx.user.update({ where: { id: userId, OR: [{ disabled: false }, { disabled: null }, { disabled: { isSet: false } }] },
    data: { projectWriteToken: randomUUID() }, select: { id: true } });
}

export function ownerWrite<T>(userId: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
  return usageTransaction(async (tx) => { await lockActiveOwner(tx, userId); return work(tx); });
}
