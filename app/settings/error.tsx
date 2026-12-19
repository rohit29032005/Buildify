"use client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
export default function SettingsError({ reset }: { reset: () => void }) {
  return <main id="main-content" tabIndex={-1} className="mx-auto max-w-xl space-y-4 p-8"><h1 className="text-2xl font-bold">Settings could not be loaded</h1>
    <p role="alert">Check your connection or sign in again. No account change was made by loading this page.</p>
    <Button onClick={reset}>Try again</Button> <Link href="/auth/sign-in" className="underline">Sign in</Link> <Link href="/dashboard" className="underline">Dashboard</Link>
  </main>;
}
