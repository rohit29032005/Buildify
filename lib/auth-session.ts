import type { Session } from "next-auth";

// Shared by Edge middleware and server code. A truthy auth error is not a session.
export function isAuthenticatedSession(session: unknown): session is Session {
  if (!session || typeof session !== "object" || "error" in session) {
    return false;
  }

  const user = "user" in session ? session.user : null;
  if (!user || typeof user !== "object" || !("id" in user)) {
    return false;
  }

  return typeof user.id === "string" && user.id.trim().length > 0;
}
