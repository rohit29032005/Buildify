import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Code2, Github, Globe2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { handleGoogleSignIn, handleGithubSignIn } from "@/modules/auth/actions/sign-in";
import { brandArtwork, type BrandArtworkName } from "@/lib/brand-art";

function Artwork({ name, className, priority = false }: { name: BrandArtworkName; className?: string; priority?: boolean }) {
  return <Image src={brandArtwork[name]} alt="" aria-hidden="true" width={100} height={100} sizes="100px" priority={priority} className={`shrink-0 object-contain ${className ?? "size-16"}`} data-brand-art={name} />;
}

function GoogleIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4" fill="currentColor"><path d="M21.6 12.23c0-.71-.06-1.39-.18-2.04H12v3.86h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.24c1.9-1.75 2.98-4.33 2.98-7.34ZM12 22c2.7 0 4.96-.9 6.62-2.43l-3.24-2.5c-.9.6-2.04.97-3.38.97-2.6 0-4.82-1.76-5.61-4.13H3.05v2.58A10 10 0 0 0 12 22ZM6.39 13.91A6 6 0 0 1 6.07 12c0-.66.11-1.3.32-1.91V7.51H3.05A10 10 0 0 0 2 12c0 1.61.38 3.14 1.05 4.49l3.34-2.58ZM12 5.96c1.47 0 2.79.51 3.83 1.51L18.7 4.6A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.95 5.51l3.34 2.58A5.99 5.99 0 0 1 12 5.96Z" /></svg>;
}

const features = [
  { artwork: "code", title: "A workspace that stays out of your way.", text: "Start from a template. Edit your files and see your project take shape in the browser." },
  { artwork: "idea", title: "A little help for your next big idea.", text: "Describe a change to the AI Builder. Review its proposed files, then choose what to apply." },
  { artwork: "save", title: "Your projects. Your next step.", text: "Save your progress, return to your private playgrounds, and download your work when you need it." },
] satisfies { artwork: BrandArtworkName; title: string; text: string }[];

export default function LandingPage() {
  return <div className="overflow-x-clip bg-background text-foreground">
    <header className="mx-auto flex max-w-7xl items-center justify-between gap-3 border-b px-5 py-5 sm:px-8">
      <Link href="/" aria-label="Buildify home" className="flex items-center gap-2 text-xl font-extrabold tracking-tight">
        <Image src="/brand/buildify-mark.svg" alt="" width={36} height={36} priority />Buildify
      </Link>
      <nav aria-label="Main navigation" className="flex items-center gap-3 sm:gap-6">
        <Link href="#workspace" className="hidden text-sm text-muted-foreground hover:text-foreground sm:block">The workspace</Link>
        <Link href="/help" className="hidden text-sm text-muted-foreground hover:text-foreground sm:block">Help</Link>
        <ThemeToggle />
        <Button asChild variant="outline" size="sm" className="rounded-full"><Link href="/auth/sign-in">Log in <ArrowRight aria-hidden="true" /></Link></Button>
        <Button asChild size="sm" className="hidden rounded-full sm:inline-flex"><Link href="/auth/sign-up">Sign up</Link></Button>
      </nav>
    </header>

    <main id="main-content" tabIndex={-1}>
      <section className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 pb-16 pt-14 sm:px-8 sm:pt-20 lg:grid-cols-[1fr_1.05fr] lg:gap-10 lg:pb-24 lg:pt-24">
        <div>
          <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#E93F3F]/25 bg-[#E93F3F]/5 px-3 py-1.5 text-xs font-medium"><span className="size-1.5 rounded-full bg-[#E93F3F]" />Big ideas. One browser tab.</p>
          <h1 className="max-w-xl text-5xl font-extrabold leading-[1.06] tracking-[-0.045em] sm:text-6xl lg:text-7xl">Less setup.<br />More <span className="text-[#E93F3F]">building.</span></h1>
          <p className="mt-6 max-w-md text-base leading-7 text-muted-foreground sm:text-lg">That idea you keep thinking about? Give it a place to start. Code, preview, and build with AI, all in your browser.</p>
          <div id="get-started" className="mt-8 grid max-w-sm gap-3 scroll-mt-6">
            <form action={handleGithubSignIn}><Button type="submit" size="lg" className="w-full rounded-xl"><Github aria-hidden="true" />Continue with GitHub<ArrowRight aria-hidden="true" className="ml-auto" /></Button></form>
            <form action={handleGoogleSignIn}><Button type="submit" variant="outline" size="lg" className="w-full rounded-xl"><GoogleIcon />Continue with Google<ArrowRight aria-hidden="true" className="ml-auto" /></Button></form>
            <p className="text-center text-sm text-muted-foreground">New here? <Link href="/auth/sign-up" className="font-medium text-foreground underline underline-offset-4">Create an account</Link></p>
          </div>
          <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground"><Check aria-hidden="true" className="size-3.5 text-[#E93F3F]" />No local installation to get started.</p>
          <p className="mt-5 max-w-sm text-xs leading-5 text-muted-foreground">Before signing in, read our <Link href="/terms" className="underline underline-offset-2">service guidelines</Link> and <Link href="/privacy" className="underline underline-offset-2">privacy notice</Link>.</p>
        </div>

        <div id="workspace" aria-label="Illustration of the Buildify workspace" className="min-w-0 scroll-mt-6">
          <div aria-hidden="true" className="mb-3 flex items-center justify-end gap-3 px-2">
            <span className="rounded-full border bg-card px-3 py-2 text-[10px] font-semibold tracking-wide text-muted-foreground">A LITTLE IDEA. A BIG START.</span>
            <Artwork name="rocket" priority className="size-16 -rotate-12 drop-shadow-[0_8px_14px_rgba(0,0,0,0.18)] sm:size-20" />
          </div>
          <div className="rounded-2xl border bg-card p-2 shadow-[0_25px_90px_-35px_rgba(233,63,63,0.3)] sm:rounded-3xl sm:p-3">
            <div className="overflow-hidden rounded-xl border bg-[#101114] text-zinc-200 sm:rounded-2xl">
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 text-[11px]"><span className="flex gap-1.5" aria-hidden="true"><i className="size-2 rounded-full bg-[#E93F3F]" /><i className="size-2 rounded-full bg-amber-300" /><i className="size-2 rounded-full bg-emerald-400" /></span><span className="font-mono text-zinc-400">my-first-idea / index.html</span><Code2 aria-hidden="true" className="size-3.5 text-zinc-500" /></div>
              <div className="grid min-h-64 grid-cols-[0.9fr_1.1fr] sm:min-h-80">
                <div className="min-w-0 border-r border-white/10 px-3 py-5 font-mono text-[10px] leading-6 sm:px-4 sm:text-xs"><p className="mb-5 text-zinc-500">01 <span className="ml-2 text-zinc-300">index.html</span></p><div className="space-y-1 break-words"><p className="text-[#F08080]">&lt;main&gt;</p><p className="pl-3 text-violet-300">&lt;h1&gt;</p><p className="pl-5 text-zinc-200">Hello, new idea.</p><p className="pl-3 text-violet-300">&lt;/h1&gt;</p><p className="pl-3 text-emerald-300">&lt;p&gt;Let&apos;s build.&lt;/p&gt;</p><p className="text-[#F08080]">&lt;/main&gt;</p></div><span className="mt-6 inline-block h-4 w-1.5 bg-[#E93F3F]" aria-hidden="true" /></div>
                <div className="flex min-w-0 flex-col bg-[#F8F6F2] p-3 text-zinc-950 sm:p-5"><p className="flex items-center gap-1.5 text-[9px] text-zinc-500 sm:text-[10px]"><Globe2 aria-hidden="true" className="size-3" />Live preview</p><div className="my-auto py-6"><Artwork name="idea" priority className="mb-3 size-14 -rotate-6 sm:size-16" /><p className="text-2xl font-extrabold leading-tight tracking-tight sm:text-4xl">Hello,<br />new idea.</p><p className="mt-3 text-xs text-zinc-600">A small start.<br />Something that&apos;s yours.</p><div className="mt-5 inline-flex items-center gap-2 rounded-full bg-zinc-950 px-3 py-2 text-[10px] font-medium text-white">Let&apos;s build <ArrowRight aria-hidden="true" className="size-3" /></div></div></div>
              </div>
              <div className="flex items-start gap-3 border-t border-white/10 px-4 py-4"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#E93F3F]/15"><Image src="/brand/buildify-mark.svg" alt="" width={24} height={24} /></span><div className="text-xs leading-5"><p className="font-medium text-zinc-100">Your idea, with a little momentum.</p><p className="text-zinc-400">Ask AI for a change. Review it. Make it yours.</p></div></div>
            </div>
          </div>
          <p className="mt-4 text-center text-[11px] text-muted-foreground">A look at your workspace. Sign in to start your own.</p>
        </div>
      </section>

      <section aria-labelledby="features-heading" className="border-y bg-muted/25">
        <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20">
          <div className="mb-9 flex flex-wrap items-end justify-between gap-4"><div><p className="mb-3 text-xs font-semibold uppercase tracking-widest text-red-700 dark:text-red-400">From &ldquo;what if&rdquo; to &ldquo;look at this&rdquo;</p><h2 id="features-heading" className="text-3xl font-bold tracking-tight sm:text-4xl">Room to experiment.<br />Tools to keep going.</h2></div><Link href="#get-started" className="inline-flex items-center gap-2 text-sm font-medium">Start your playground <ArrowRight aria-hidden="true" className="size-4" /></Link></div>
          <div className="grid gap-4 md:grid-cols-3">{features.map(({ artwork, title, text }) => <article key={title} className="rounded-2xl border bg-background p-6"><div className="mb-6 grid size-20 place-items-center rounded-2xl border bg-muted/40"><Artwork name={artwork} /></div><h3 className="max-w-xs text-lg font-semibold leading-6">{title}</h3><p className="mt-3 text-sm leading-6 text-muted-foreground">{text}</p></article>)}</div>
        </div>
      </section>

      <section className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-6 px-5 py-14 sm:px-8"><div className="flex items-center gap-4"><div aria-hidden="true" className="hidden shrink-0 rounded-2xl border bg-muted/30 p-2 sm:block"><Artwork name="rocket" className="size-20 rotate-6" /></div><div><p className="text-2xl font-bold tracking-tight sm:text-3xl">Your next project starts with a click.</p><p className="mt-2 text-sm text-muted-foreground">Pick a template. Open a playground. See where it goes.</p></div></div><Button asChild variant="brand" size="lg" className="rounded-full bg-[#c93030] hover:bg-[#b52a2a]"><Link href="#get-started"><Play aria-hidden="true" className="size-4" />Let&apos;s make something</Link></Button></section>
    </main>

    <footer className="border-t px-5 py-6 sm:px-8"><div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 text-xs text-muted-foreground"><div className="space-y-2"><p>Buildify. Made for your next idea.</p><p>3D graphics by <a href="https://icons8.com/" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">Icons8</a></p></div><nav aria-label="Help and privacy" className="flex flex-wrap gap-5"><Link href="/help" className="hover:text-foreground">Help</Link><Link href="/privacy" className="hover:text-foreground">Privacy</Link><Link href="/terms" className="hover:text-foreground">Service guidelines</Link></nav></div></footer>
  </div>;
}
