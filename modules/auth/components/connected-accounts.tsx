import { Button } from "@/components/ui/button";
import type { LinkProvider } from "@/lib/auth-link-intent";

export default function ConnectedAccounts({ providers, linked, failed, connect }: { providers: string[]; linked?: string; failed?: boolean; connect?: LinkProvider }) {
  const connected = new Set(providers);
  const pending = connect && !connected.has(connect) && !failed ? connect : undefined;
  return <section id="connected-accounts" aria-labelledby="connected-accounts-heading" className="scroll-mt-24 space-y-4 rounded-lg border p-6">
    <h2 id="connected-accounts-heading" className="text-xl font-semibold">Connected sign-in methods</h2>
    {pending ? <p role="status">Check your email address above, then choose <strong>Connect {pending === "github" ? "GitHub" : "Google"}</strong> below. Finish in this browser within five minutes.</p>
      : <p>Connect another sign-in method to use the same Buildify account and saved projects.</p>}
    {linked && connected.has(linked) && <p role="status" className="text-sm">{linked === "github" ? "GitHub" : "Google"} is connected. You can use it to sign in to this account.</p>}
    {failed && <p role="alert" className="text-sm text-destructive">The connection could not be started. Please sign in again and retry. If it continues, contact support.</p>}
    <ul className="space-y-3">{(["google", "github"] as const).map(provider => <li key={provider} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
      <span className="font-medium">{provider === "github" ? "GitHub" : "Google"}</span>
      {connected.has(provider) ? <span className="text-sm text-muted-foreground">Connected</span> : <form action={`/api/account/link/${provider}`} method="post"><Button type="submit" variant={pending === provider ? "default" : "outline"}>Connect {provider === "github" ? "GitHub" : "Google"}</Button></form>}
    </li>)}</ul>
  </section>;
}
