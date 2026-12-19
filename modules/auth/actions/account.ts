"use server";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { signIn } from "@/auth";
import { currentUser } from ".";
import { createLinkIntent, linkCookieName, linkCookieOptions, type LinkProvider } from "@/lib/auth-link-intent";

async function startLink(provider: LinkProvider) {
  const user = await currentUser();
  if (!user?.id) throw new Error("Please sign in before linking an account.");
  const value = createLinkIntent(user.id, provider, process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET ?? "", Date.now(), user.sessionVersion);
  (await cookies()).set(linkCookieName(provider), value, linkCookieOptions(provider));
  await signIn(provider, { redirectTo: "/dashboard" });
}

export async function linkGoogleAccount() { await startLink("google"); }
export async function linkGitHubAccount() { await startLink("github"); }

export async function revokeAllSessions() {
  const user = await currentUser();
  if (!user?.id) throw new Error("Please sign in to manage your sessions.");
  const version = user.sessionVersion ?? 0;
  const result = await db.user.updateMany({
    where: {
      id: user.id,
      ...(version === 0 ? { OR: [{ sessionVersion: 0 }, { sessionVersion: null }, { sessionVersion: { isSet: false } }] } : { sessionVersion: version }),
    },
    data: { sessionVersion: version + 1 },
  });
  if (result.count !== 1) throw new Error("Your session changed. Please sign in again.");
  return { success: true };
}
