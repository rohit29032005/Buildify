import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import type { NextAuthConfig } from "next-auth";
import { getVerifiedGitHubProfile } from "@/lib/github-profile";
import { recordEvent } from "@/lib/telemetry";

export default {
  // Auth.js errors can carry provider responses or credentials. Keep only a
  // fixed operational signal; detailed troubleshooting belongs in staging.
  logger: { error: () => recordEvent("auth_error", { component: "auth" }), warn: () => recordEvent("auth_error", { component: "auth" }), debug: () => {} },
  session: { strategy: "jwt" },
  pages: { signIn: "/auth/sign-in", error: "/auth/sign-in" },
  callbacks: {
    session({ session, token }) {
      if (session.user) {
        session.user.id = typeof token.sub === "string" ? token.sub : "";
        session.user.role = token.role;
        session.user.sessionVersion = token.sessionVersion ?? 0;
      }
      return session;
    },
  },
  providers: [
    // Dashboard-pasted credentials can contain accidental surrounding whitespace.
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID?.trim(),
      clientSecret: process.env.AUTH_GITHUB_SECRET?.trim(),
      userinfo: {
        url: "https://api.github.com/user",
        request: ({ tokens }: { tokens: { access_token?: string } }) => getVerifiedGitHubProfile(tokens.access_token),
      },
    }),
    Google({
      clientId: process.env.AUTH_GOOGLE_ID?.trim(),
      clientSecret: process.env.AUTH_GOOGLE_SECRET?.trim(),
    }),
  ],
} satisfies NextAuthConfig;
