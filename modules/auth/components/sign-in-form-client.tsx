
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
import { handleGoogleSignIn, handleGithubSignIn } from "../actions/sign-in";

const SignInFormClient = ({ error, mode = "sign-in" }: { error?: string; mode?: "sign-in" | "sign-up" }) => {
  const signingUp = mode === "sign-up";
  const messages: Record<string, string> = {
    OAuthAccountNotLinked: "Sign in with your original provider, then link the other provider from the account menu. Accounts are not combined by email alone.",
    AccountLinkRequired: "The connection request was not received. While signed in, open Account settings and choose Connect GitHub or Connect Google. Complete the connection in the same browser.",
    AccountLinkExpired: "The connection request expired. Return to Account settings and start the connection again. Complete it within five minutes.",
    AccountLinkConflict: "That provider or its email belongs to a different Buildify account. Sign in to that original account to manage its connections. Your accounts and projects have not been combined.",
    AccessDenied: "Sign-in was not allowed. Use an account with a verified email, or sign in with your original provider.",
    Configuration: "Sign-in is temporarily unavailable. Please try again later.",
  };
  const message = error ? messages[error] ?? "Sign-in could not be completed. Please try again." : null;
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


