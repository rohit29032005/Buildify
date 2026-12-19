import type { JWT } from "next-auth/jwt";
import type { UserRole } from "@prisma/client";

interface SessionUser {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  role: UserRole;
  disabled: boolean | null;
  sessionVersion: number | null;
}

export function validateSessionToken(token: JWT, user: SessionUser | null, freshSignIn: boolean): JWT | null {
  if (!user || user.disabled === true || !token.sub || token.sub !== user.id) return null;
  const version = user.sessionVersion ?? 0;
  const issuedVersion = token.sessionVersion ?? 0;
  if (!Number.isSafeInteger(version) || version < 0 ||
      (!freshSignIn && (!Number.isSafeInteger(issuedVersion) || issuedVersion !== version))) return null;
  return { ...token, name: user.name, email: user.email, picture: user.image, role: user.role, sessionVersion: version };
}
