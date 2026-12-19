import "server-only";
import { db } from "@/lib/db";
import { withDeadline } from "@/lib/deadline";
import { cache } from "react";

// Let callers distinguish unavailable storage from a missing/revoked account.
export const getUserById = cache(async (id: string) => {
  return withDeadline(db.user.findUnique({
    where: { id },
    select: { id: true, name: true, email: true, image: true, role: true, disabled: true, sessionVersion: true },
  }), 10_000);
});
