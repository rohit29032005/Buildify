import Link from "next/link";

export function Footer() {
  return <footer className="border-t px-4 py-6 text-sm text-muted-foreground">
    <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
      <p>&copy; {new Date().getFullYear()} VibeCode Editor</p>
      <nav aria-label="Help and privacy" className="flex flex-wrap gap-4">
        <Link href="/help" className="underline">Help</Link>
        <Link href="/privacy" className="underline">Privacy</Link>
        <Link href="/terms" className="underline">Service guidelines</Link>
        <Link href="/settings" className="underline">Account settings</Link>
      </nav>
    </div>
  </footer>;
}
