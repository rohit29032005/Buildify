"use client";

import { useState } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteMyAccount } from "../actions/privacy";
import { revokeAllSessions } from "../actions/account";
import { clearBrowserDrafts } from "@/modules/playground/lib/draft-storage";

export default function AccountSettings({ ownerId }: { ownerId: string }) {
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [deleted, setDeleted] = useState(false);
  const perform = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setMessage(""); setError("");
    try { await work(); } catch { setError("The operation could not be confirmed. Please retry or sign in again."); }
    finally { setBusy(false); }
  };
  if (deleted) return <section className="space-y-4 rounded-lg border p-6">
    <h2 className="text-xl font-semibold">Account deleted</h2>
    <p role="status">Your account and its saved application data have been removed. Existing sessions can no longer access it.</p>
    {error && <p role="alert">{error}</p>}
    <p>Copies downloaded to files, other browser profiles, provider systems and backups are separate. See the <Link href="/privacy" className="underline">data-handling notice</Link>.</p>
    <Button onClick={() => void signOut({ callbackUrl: "/auth/sign-in" })}>Return to sign in</Button>
  </section>;
  return <div className="space-y-6" aria-busy={busy}>
    {message && <p role="status" className="rounded-md border p-3">{message}</p>}
    {error && <p role="alert" className="rounded-md border border-destructive p-3">{error}</p>}
    <section className="space-y-3 rounded-lg border p-6">
      <h2 className="text-xl font-semibold">Download your account data</h2>
      <p>Includes your profile, linked provider identities, saved projects and code, favourites, and any saved messages. Provider credentials are excluded. Unsaved browser drafts are separate: download those in the editor first.</p>
      <p className="text-sm text-muted-foreground">Save and stop editing before export. The download contains JSON records, one per line. Its final record must have type “complete”; an “error” record or missing final record means the download is incomplete. It is a data copy, not a database backup or an automatic restore file. Two requests per hour are allowed.</p>
      <Button asChild variant="outline"><a href="/api/account/export" download="vibecode-account.jsonl">Download account data</a></Button>
    </section>
    <section className="space-y-3 rounded-lg border p-6">
      <h2 className="text-xl font-semibold">Browser recovery copies</h2>
      <p>Recovery copies contain your code and remain in this browser after logout. Close your other editor tabs and download any unsaved work before clearing them. This clears only this account’s copies in the current browser profile; saved server projects stay available.</p>
      <Button variant="outline" disabled={busy} onClick={() => {
        if (!window.confirm("Permanently clear this account’s recovery copies in this browser? Download unsaved work and close other editor tabs first.")) return;
        void perform(async () => { const count = await clearBrowserDrafts(ownerId); setMessage(`Cleared ${count} browser recovery ${count === 1 ? "copy" : "copies"}.`); });
      }}>Clear my browser recovery copies</Button>
    </section>
    <section className="space-y-3 rounded-lg border p-6">
      <h2 className="text-xl font-semibold">Sessions</h2>
      <p>Sign out on every device, including this one. Save your work first.</p>
      <Button variant="outline" disabled={busy} onClick={() => {
        if (!window.confirm("Sign out on all devices, including this one? Save your work first.")) return;
        void perform(async () => { await revokeAllSessions(); await signOut({ callbackUrl: "/auth/sign-in" }); });
      }}>Sign out on all devices</Button>
    </section>
    <section className="space-y-3 rounded-lg border border-destructive p-6">
      <h2 className="text-xl font-semibold">Delete your account</h2>
      <p id="delete-description">This permanently removes your profile, linked sign-in identities, saved projects and files, favourites, saved messages, and cached AI results from the application database. Download what you need first. Signing in again creates a new account; it does not restore deleted projects.</p>
      <p className="text-sm text-muted-foreground">This also clears this account’s recovery copies in this browser when storage is available. Other browsers, downloaded files, backups and data already sent to providers require separate handling. Aggregate usage counters and short-lived hashed rate records expire separately.</p>
      <form className="space-y-3" onSubmit={(event) => {
        event.preventDefault();
        if (confirmation !== "DELETE" || busy) return;
        void perform(async () => {
          const result = await deleteMyAccount(confirmation);
          if (!result.success) { setError(result.message); return; }
          setDeleted(true);
          try { await clearBrowserDrafts(ownerId, true); }
          catch { setError("Your account was deleted, but this browser’s recovery copies could not be cleared. Close other editor tabs and clear this site’s browser storage manually. Downloaded files and other browser profiles are unaffected."); }
          try { await signOut({ redirect: false }); } catch { /* DB deletion already invalidates every session. */ }
        });
      }}>
        <Label htmlFor="delete-confirmation">Type DELETE to confirm</Label>
        <Input id="delete-confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" spellCheck={false} aria-describedby="delete-description" disabled={busy} />
        <Button type="submit" variant="destructive" disabled={busy || confirmation !== "DELETE"}>{busy ? "Working..." : "Permanently delete my account"}</Button>
      </form>
    </section>
  </div>;
}
