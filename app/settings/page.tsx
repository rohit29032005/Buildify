import { redirect } from "next/navigation";
import Link from "next/link";
import { currentUser } from "@/modules/auth/actions";
import { db } from "@/lib/db";
import { withDeadline } from "@/lib/deadline";
import AccountSettings from "@/modules/auth/components/account-settings";
import ConnectedAccounts from "@/modules/auth/components/connected-accounts";
import { Header } from "@/modules/home/header";
import { Footer } from "@/modules/home/footer";

export const metadata = { title: "Account settings" };
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ linked?: string; linkError?: string; connect?: string }> }) {
  const { linked, linkError, connect } = await searchParams;
  const user = await currentUser();
  if (!user?.id) redirect("/auth/sign-in");
  const accounts = await withDeadline(db.account.findMany({ where: { userId: user.id }, select: { provider: true }, take: 50 }), 10_000);
  return <><Header /><main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
    <h1 className="text-3xl font-bold">Account settings</h1>
    <section className="space-y-2 rounded-lg border p-6">
      <h2 className="text-xl font-semibold">Profile and sign-in</h2>
      <p className="break-words">{user.name ?? "Your account"} · {user.email}</p>
      <p>Profile details come from your sign-in provider. Manage your sign-in methods below.</p>
      <p><Link href="/privacy" className="underline">How your data is used</Link> · <Link href="/help" className="underline">Help and recovery</Link></p>
    </section>
    <ConnectedAccounts providers={accounts.map(account => account.provider)}
      linked={linked === "github" || linked === "google" ? linked : undefined}
      connect={connect === "github" || connect === "google" ? connect : undefined}
      failed={linkError === "unavailable"} />
    <AccountSettings ownerId={user.id} />
  </main><Footer /></>;
}
