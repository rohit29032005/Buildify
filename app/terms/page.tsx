import Link from "next/link";
import { ContactDetails, InformationPage } from "@/components/information-page";

export const metadata = { title: "Service guidelines" };
export default function TermsPage() {
  return <InformationPage title="Service guidelines">
    <p>These guidelines explain how to use VibeCode Editor and its current limits. Last updated 18 December 2026.</p>
    <section><h2>Use your own account and authorized code</h2><p>Use a sign-in identity you control. Only upload or run code and data that you have permission to use. Do not attempt to access another person’s projects, bypass limits or abuse external services. Treat dependency packages and generated code as untrusted until you have reviewed them.</p></section>
    <section><h2>Keep copies of important work</h2><p>Check the save status before leaving the editor. A conflict means another tab changed the saved project; download your draft before reloading. Browser recovery storage can fail or be cleared. Export or download important work separately. Deleting projects or your account is permanent within the application.</p></section>
    <section><h2>AI and browser previews</h2><p>AI generation is optional, sends selected code to a provider, and can produce incorrect or unsafe results. Review changes before applying or running them. See <Link href="/privacy#ai">AI data handling</Link>. Dependencies and project code run in your browser preview and may make network requests. Preview compatibility depends on your browser and its storage/security settings.</p></section>
    <section><h2>Availability and limits</h2><p>Quotas, project/file size limits and timeouts protect the service. Reaching an AI limit does not prevent ordinary editing or saving within their own limits. Network, hosting, database and provider failures can interrupt operations. A successful local test does not establish a service availability or scaling guarantee.</p></section>
    <ContactDetails />
  </InformationPage>;
}
