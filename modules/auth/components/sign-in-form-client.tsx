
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
import { signIn } from "@/auth";

async function handleGoogleSignIn(){
"use server"
await signIn("google", { redirectTo: "/dashboard" })
}

async function handleGithubSignIn(){
"use server"
await signIn("github", { redirectTo: "/dashboard" })
}

const SignInFormClient = ({ error }: { error?: string }) => {
  const messages: Record<string, string> = {
    OAuthAccountNotLinked: "Sign in with your original provider, then link the other provider from the account menu. Accounts are not combined by email alone.",
    AccessDenied: "Sign-in was not allowed. Use an account with a verified email, or sign in with your original provider.",
    Configuration: "Sign-in is temporarily unavailable. Please try again later.",
  };
  const message = error ? messages[error] ?? "Sign-in could not be completed. Please try again." : null;
  return (
    <Card className="w-full max-w-md">
      <CardHeader className="space-y-1">
        <CardTitle className="text-2xl font-bold text-center">
          Sign In
        </CardTitle>
        <CardDescription className="text-center">
          Choose your preferred sign-in method
        </CardDescription>
      </CardHeader>

      <CardContent className="grid gap-4">
        {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
        <form action={handleGoogleSignIn}>
          <Button type="submit" variant={"outline"} className="w-full">
            <Chrome className="mr-2 h-4 w-4" />
            <span>Sign in with google</span>
          </Button>
        </form>
        <form action={handleGithubSignIn}>
          <Button type="submit" variant={"outline"} className="w-full">
            <Github className="mr-2 h-4 w-4" />
            <span>Sign in with github</span>
          </Button>
        </form>
      </CardContent>

      <CardFooter>
        <p className="text-sm text-center text-gray-500 dark:text-gray-400 w-full">
          Before signing in, read our{" "}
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


