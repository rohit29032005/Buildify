"use client";
import { Button } from "@/components/ui/button";
import Link from "next/link";

export default function DashboardError({ reset }: { reset: () => void }) {
  return <main className="mx-auto max-w-xl space-y-4 p-8">
    <h1 className="text-xl font-semibold">Your projects could not be loaded</h1>
    <p role="alert">The service may be temporarily unavailable. Your saved projects have not been replaced with an empty list.</p>
    <Button onClick={reset}>Try again</Button>
    <p><Link href="/auth/sign-in" className="underline">Sign in again</Link></p>
  </main>;
}
