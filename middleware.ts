import NextAuth from "next-auth";
import { NextResponse, type NextFetchEvent, type NextMiddleware, type NextRequest } from "next/server";

import {
  apiAuthPrefix,
  publicRoutes,
  authRoutes,
} from "@/routes";
import authConfig from "./auth.config";
import { isAuthenticatedSession } from "@/lib/auth-session";

const { auth } = NextAuth(authConfig);

const protectedMiddleware: NextMiddleware = auth((req) => {
  const { nextUrl } = req;
  const isLoggedIn = isAuthenticatedSession(req.auth);
  const isApiAuthRoute =
    nextUrl.pathname === apiAuthPrefix ||
    nextUrl.pathname.startsWith(`${apiAuthPrefix}/`);
  const isPublicRoute = publicRoutes.includes(nextUrl.pathname);
  const isAuthRoute = authRoutes.includes(nextUrl.pathname);

  if (isApiAuthRoute) return null;

  // Only the server can check whether an encrypted JWT has been revoked.
  // Always allow the sign-in page so an obsolete cookie cannot cause a loop.
  if (isAuthRoute) return null;

  if (!isLoggedIn && !isPublicRoute) {
    if (nextUrl.pathname.startsWith("/api/")) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    return Response.redirect(new URL("/auth/sign-in", nextUrl));
  }

  return null;
});

// Health probes must remain reachable when authentication configuration or the
// database is unavailable. The exception is deliberately exact, not a prefix.
export default function middleware(req: NextRequest, event: NextFetchEvent) {
  if (req.nextUrl.pathname === "/api/health/live" || req.nextUrl.pathname === "/api/health/ready") return NextResponse.next();
  return protectedMiddleware(req, event);
}

export const config = {
  matcher: ["/((?!.+\\.[\\w]+$|_next).*)", "/", "/(api|trpc)(.*)"],
};
