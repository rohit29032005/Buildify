"use server";

import { currentUser } from "@/modules/auth/actions";
import { usageKey, usageTransaction } from "@/lib/usage-limits";
import { recordEvent } from "@/lib/telemetry";

export async function deleteMyAccount(confirmation: unknown) {
  const user = await currentUser();
  if (!user?.id) return { success: false as const, message: "Please sign in again before deleting your account." };
  if (confirmation !== "DELETE") return { success: false as const, message: "Type DELETE to confirm permanent account deletion." };
  const version = user.sessionVersion ?? 0;
  try {
    await usageTransaction(async (tx) => {
      // The real owner write is shared with project/code/AI/link writes. A
      // conflict retries the entire deletion; partial cascades roll back.
      await tx.user.update({ where: { id: user.id, AND: [
        { OR: [{ disabled: false }, { disabled: null }, { disabled: { isSet: false } }] },
        version === 0 ? { OR: [{ sessionVersion: 0 }, { sessionVersion: null }, { sessionVersion: { isSet: false } }] } : { sessionVersion: version },
      ] }, data: { disabled: true, sessionVersion: version + 1 }, select: { id: true } });
      await tx.aiGeneration.deleteMany({ where: { userId: user.id } });
      await tx.resourceLease.deleteMany({ where: { id: usageKey("ai-user-lease", user.id) } });
      // Existing Prisma cascades remove provider identities, projects, saved
      // files, favourites and saved messages in this same transaction.
      await tx.user.delete({ where: { id: user.id }, select: { id: true } });
    });
    recordEvent("account_deleted", { component: "settings" });
    return { success: true as const };
  } catch {
    recordEvent("account_delete_failed", { component: "settings" });
    return { success: false as const, message: "Deletion could not be confirmed. Sign in again to check the account before retrying. No partial deletion is committed." };
  }
}
