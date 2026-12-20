"use server";

import { signIn } from "@/auth";
import { cookies } from "next/headers";
import { linkCookieName, linkCookieOptions, recoveryCookieName, type LinkProvider } from "@/lib/auth-link-intent";
import { DEFAULT_LOGIN_REDIRECT } from "@/routes";

async function beginSignIn(provider: LinkProvider, recovery = false) {
  const jar = await cookies();
  const options = linkCookieOptions(provider);
  // A cancelled Connect flow must never turn an ordinary sign-in into a link.
  jar.set(linkCookieName(provider), "", { ...options, maxAge: 0 });
  jar.set(recoveryCookieName(provider), recovery ? "existing" : "", { ...options, maxAge: recovery ? 900 : 0 });
  if (!recovery) return signIn(provider, { redirectTo: DEFAULT_LOGIN_REDIRECT });

  const connect = provider === "google" ? "github" : "google";
  return signIn(provider, { redirectTo: `/settings?connect=${connect}#connected-accounts` },
    provider === "google" ? { prompt: "select_account" } : undefined);
}

export async function handleGoogleSignIn() {
  await beginSignIn("google");
}

export async function handleGithubSignIn() {
  await beginSignIn("github");
}

export async function recoverWithGoogle() {
  await beginSignIn("google", true);
}

export async function recoverWithGitHub() {
  await beginSignIn("github", true);
}
