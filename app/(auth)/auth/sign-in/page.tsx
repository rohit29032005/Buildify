import SignInFormClient from "@/modules/auth/components/sign-in-form-client";
import { auth } from "@/auth";
import { isAuthenticatedSession } from "@/lib/auth-session";
import { DEFAULT_LOGIN_REDIRECT } from "@/routes";
import { redirect } from "next/navigation";

export const metadata = { title: "Sign in | Buildify" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string; provider?: string; retry?: string }> }) {
  const { error, provider, retry } = await searchParams;
  const signedIn = (!error || error === "OAuthAccountNotLinked") && isAuthenticatedSession(await auth());
  if (!error && signedIn) redirect(DEFAULT_LOGIN_REDIRECT);
  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen flex items-center justify-center bg-background px-4 py-8">
      <SignInFormClient error={typeof error === "string" ? error : undefined}
        provider={provider === "github" || provider === "google" ? provider : undefined}
        retry={retry === "1"} signedIn={signedIn} />
    </main>
  );
}
