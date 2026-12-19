import "server-only";

import { auth } from "@/auth";
import { isAuthenticatedSession } from "@/lib/auth-session";
import { cache } from "react";

// This is an internal server helper, not a remotely callable Server Action.
export const currentUser = cache(async () => {
  const session = await auth();
  return isAuthenticatedSession(session) ? session.user : undefined;
});
