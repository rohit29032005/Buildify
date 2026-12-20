import SignInFormClient from "@/modules/auth/components/sign-in-form-client";
import { auth } from "@/auth";
import { isAuthenticatedSession } from "@/lib/auth-session";
import { DEFAULT_LOGIN_REDIRECT } from "@/routes";
import { redirect } from "next/navigation";

export const metadata = { title: "Sign in | Buildify" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!error && isAuthenticatedSession(await auth())) redirect(DEFAULT_LOGIN_REDIRECT);
  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen flex items-center justify-center bg-background px-4 py-8">
      <SignInFormClient error={typeof error === "string" ? error : undefined} />
    </main>
  );
}
