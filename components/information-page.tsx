import Link from "next/link";
import { Footer } from "@/modules/home/footer";
import { siteContact } from "@/lib/site-contact";

export function ContactDetails() {
  const contact = siteContact();
  return <section id="contact" className="space-y-2"><h2 className="text-xl font-semibold">Contact</h2>
    {contact.name && <p>Operated by {contact.name}.</p>}
    {contact.email ? <p>For help or a privacy question, email <a className="underline" href={`mailto:${contact.email}`}>{contact.email}</a>. Do not send passwords, access tokens or project secrets.</p> :
      <p>Operator contact details have not been published yet. Account data downloads and deletion are available in <Link href="/settings" className="underline">account settings</Link>.</p>}
  </section>;
}

export function InformationPage({ title, children }: { title: string; children: React.ReactNode }) {
  return <><header className="border-b px-4 py-4"><nav aria-label="Information pages" className="mx-auto flex max-w-3xl flex-wrap gap-4">
    <Link href="/dashboard" className="font-semibold">VibeCode Editor</Link><Link href="/help" className="underline">Help</Link><Link href="/privacy" className="underline">Privacy</Link><Link href="/terms" className="underline">Service guidelines</Link>
  </nav></header><main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-3xl space-y-7 px-4 py-8 leading-relaxed [\&_a]:underline [\&_h2]:text-xl [\&_h2]:font-semibold [\&_section]:space-y-2">
    <h1 className="text-3xl font-bold">{title}</h1>{children}
  </main><Footer /></>;
}
