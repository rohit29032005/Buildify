import Link from "next/link";
export default function NotFound() {
  return <main id="main-content" tabIndex={-1} className="mx-auto max-w-xl space-y-4 p-8">
    <h1 className="text-2xl font-bold">Page not found</h1>
    <p>The address may have changed. A private project also requires its original account.</p>
    <p><Link className="underline" href="/dashboard">Go to your dashboard</Link> · <Link className="underline" href="/help">Help and recovery</Link></p>
  </main>;
}
