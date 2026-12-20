import NextAuth from "next-auth";
import { cookies } from "next/headers";
import authConfig from "./auth.config";
import { getUserById } from "./modules/auth/data";
import { authAdapter } from "./modules/auth/lib/adapter";
import { authorizeOAuthSignIn } from "./modules/auth/lib/account-policy";
import { validateSessionToken } from "./modules/auth/lib/session-policy";
import { linkCookieName, linkCookieOptions, recoveryCookieName, verifyLinkIntent, type LinkProvider } from "./lib/auth-link-intent";
import { isAuthenticatedSession } from "./lib/auth-session";

export const { auth, handlers, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter: {
    ...authAdapter,
    async getUser(id) {
      // Core's OAuth linking context must not trust a decoded but revoked cookie.
      const session = await auth();
      if (!isAuthenticatedSession(session) || session.user.id !== id) return null;
      return authAdapter.getUser ? authAdapter.getUser(id) : null;
    },
  },
  secret: process.env.AUTH_SECRET,
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user, account, profile }) {
      if (!account || !["google", "github"].includes(account.provider)) return false;
      const provider = account.provider as LinkProvider;
      const jar = await cookies();
      const cookie = jar.get(linkCookieName(provider));
      if (cookie) jar.set(linkCookieName(provider), "", {
        ...linkCookieOptions(provider), maxAge: 0,
      });
      const recovering = jar.get(recoveryCookieName(provider))?.value === "existing";
      if (recovering) jar.set(recoveryCookieName(provider), "", { ...linkCookieOptions(provider), maxAge: 0 });
      const session = await auth();
      const linkIntent = cookie ? verifyLinkIntent(cookie.value, provider, process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET ?? "") : undefined;
      const result = await authorizeOAuthSignIn({
        user, account, profile,
        sessionUserId: isAuthenticatedSession(session) ? session.user.id : undefined,
        sessionVersion: isAuthenticatedSession(session) ? session.user.sessionVersion : undefined,
        linkIntent,
        existingOnly: recovering && !cookie,
      });
      // An explicit link already completed its atomic identity write. Preserve
      // the verified owner's session and show the saved connection immediately.
      if (result === true && linkIntent && isAuthenticatedSession(session)) return `/settings?linked=${provider}`;
      return result;
    },
    async jwt({ token, user, account }) {
      if (!token.sub) return null;
      try {
        const existingUser = await getUserById(token.sub);
        return validateSessionToken(token, existingUser, Boolean(user && account));
      } catch {
        // Fail closed without logging provider credentials or connection strings.
        throw new Error("Session verification is temporarily unavailable.");
      }
    },
  },
});
