import "server-only";
import { cookies } from "next/headers";
import { signIn } from "@/auth";
import { currentUser } from "../actions";
import { createLinkIntent, linkCookieName, linkCookieOptions, type LinkProvider } from "@/lib/auth-link-intent";

export async function startAccountLink(provider: LinkProvider) {
  const user = await currentUser();
  if (!user?.id) throw new Error("Please sign in before linking an account.");
  const jar = await cookies();
  const options = linkCookieOptions(provider);
  const value = createLinkIntent(user.id, provider, process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET ?? "", Date.now(), user.sessionVersion);
  jar.set(linkCookieName(provider), value, options);
  try {
    const destination = await signIn(provider, { redirect: false, redirectTo: `/settings?linked=${provider}` });
    const url = new URL(destination);
    const expectedHost = provider === "github" ? "github.com" : "accounts.google.com";
    if (url.protocol !== "https:" || url.hostname !== expectedHost || url.username || url.password || url.port) throw new Error("Account authorization could not be started.");
    return url.href;
  } catch {
    jar.set(linkCookieName(provider), "", { ...options, maxAge: 0 });
    throw new Error("Account authorization could not be started.");
  }
}
