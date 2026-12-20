
import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Chrome, Github } from "lucide-react";
import { handleGoogleSignIn, handleGithubSignIn, recoverWithGoogle, recoverWithGitHub } from "../actions/sign-in";
import type { LinkProvider } from "@/lib/auth-link-intent";

type SignInProps = {
  error?: string;
  mode?: "sign-in" | "sign-up";
  provider?: LinkProvider;
  retry?: boolean;
  signedIn?: boolean;
};

function AccountRecovery({ provider, retry, signedIn }: SignInProps) {
  const github = provider === "github";
  const target = github ? "GitHub" : "Google";
  const original = github ? "Google" : "GitHub";
  const Icon = github ? Chrome : Github;
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-center text-2xl font-bold">
          <h1>Use your existing account</h1>
        </CardTitle>
        <CardDescription className="text-center">
          {provider ? `This email already has a Buildify account. ${target} isn’t connected yet.`
            : "This email already has a Buildify account. Sign in with your original provider to add another sign-in method."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        {signedIn ? (
          <Link href="/settings#connected-accounts" className="text-center font-medium underline underline-offset-4">Open connected sign-in methods</Link>
        ) : provider ? (
          <>
            {retry && <p role="alert" className="text-destructive">That {original} account isn’t connected to Buildify. Try the one you used before.</p>}
            <ol className="list-decimal space-y-2 pl-5">
              <li>Sign in with the {original} account you used for Buildify.</li>
              <li>In account settings, choose <strong>Connect {target}</strong> and approve the connection.</li>
            </ol>
            <form action={github ? recoverWithGoogle : recoverWithGitHub}>
              <Button type="submit" className="w-full"><Icon aria-hidden="true" />Continue with {original}</Button>
            </form>
          </>
        ) : (
          <div className="grid gap-3">
            <form action={recoverWithGoogle}><Button type="submit" variant="outline" className="w-full"><Chrome aria-hidden="true" />Continue with Google</Button></form>
            <form action={recoverWithGitHub}><Button type="submit" variant="outline" className="w-full"><Github aria-hidden="true" />Continue with GitHub</Button></form>
          </div>
        )}
        <p className="text-center text-muted-foreground">Your projects stay in the same workspace.</p>
      </CardContent>
      <CardFooter className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm">
        <Link href="/auth/sign-in" className="underline underline-offset-4">Back to sign in</Link>
        <Link href="/help" className="underline underline-offset-4">Need help?</Link>
      </CardFooter>
    </Card>
  );
}

const SignInFormClient = ({ error, mode = "sign-in", ...recovery }: SignInProps) => {
  if (error === "OAuthAccountNotLinked") return <AccountRecovery {...recovery} />;
  const signingUp = mode === "sign-up";
  const messages: Record<string, string> = {
    AccountLinkRequired: "The connection request was not received. While signed in, open Account settings and choose Connect GitHub or Connect Google. Complete the connection in the same browser.",
    AccountLinkExpired: "The connection request expired. Return to Account settings and start the connection again. Complete it within five minutes.",
    AccountLinkConflict: "That provider or its email belongs to a different Buildify account. Sign in to that original account to manage its connections. Your accounts and projects have not been combined.",
    AccessDenied: "Sign-in was not allowed. Use an account with a verified email, or sign in with your original provider.",
    Configuration: "Sign-in is temporarily unavailable. Please try again later.",
  };
  const message = error ? (Object.hasOwn(messages, error) ? messages[error] : "Sign-in could not be completed. Please try again.") : null;
  return (
    <Card className="w-full max-w-md">
      <CardHeader className="space-y-1">
        <CardTitle className="text-2xl font-bold text-center">
          <h1>{signingUp ? "Create your Buildify account" : "Sign In"}</h1>
        </CardTitle>
        <CardDescription className="text-center">
          {signingUp ? "Start your own workspace with Google or GitHub." : "Choose your preferred sign-in method"}
        </CardDescription>
      </CardHeader>

      <CardContent className="grid gap-4">
        {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
        {error?.startsWith("AccountLink") && <Link href="/settings#connected-accounts" className="text-sm underline underline-offset-4">Open account settings</Link>}
        <form action={handleGoogleSignIn}>
          <Button type="submit" variant={"outline"} className="w-full">
            <Chrome className="mr-2 h-4 w-4" />
            <span>{signingUp ? "Sign up with Google" : "Sign in with google"}</span>
          </Button>
        </form>
        <form action={handleGithubSignIn}>
          <Button type="submit" variant={"outline"} className="w-full">
            <Github className="mr-2 h-4 w-4" />
            <span>{signingUp ? "Sign up with GitHub" : "Sign in with github"}</span>
          </Button>
        </form>
        <p className="text-center text-sm text-muted-foreground">
          {signingUp ? "Already have an account? " : "New to Buildify? "}
          <Link href={signingUp ? "/auth/sign-in" : "/auth/sign-up"} className="font-medium text-foreground underline underline-offset-4">{signingUp ? "Sign in" : "Create an account"}</Link>
        </p>
      </CardContent>

      <CardFooter>
        <p className="text-sm text-center text-gray-500 dark:text-gray-400 w-full">
          Before {signingUp ? "creating an account" : "signing in"}, read our{" "}
          <Link href="/terms" className="underline hover:text-primary">service guidelines</Link>{" "}
          and{" "}
          <Link href="/privacy" className="underline hover:text-primary">privacy and data-handling notice</Link>
          .
          {" "}<Link href="/help" className="underline">Need help?</Link>
        </p>
      </CardFooter>
    </Card>
  );
};

export default SignInFormClient;


