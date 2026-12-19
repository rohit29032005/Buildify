import AddNewButton from "@/modules/dashboard/components/add-new";
import AddRepo from "@/modules/dashboard/components/add-repo";
import EmptyState from "@/modules/dashboard/components/empty-state";
import ProjectTable from "@/modules/dashboard/components/project-table";
import {
  deleteProjectById,
  duplicateProjectById,
  editProjectById,
  getPlaygroundPage,
} from "@/modules/dashboard/actions";
import { Header } from "@/modules/home/header";
import Link from "next/link";
import { Footer } from "@/modules/home/footer";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  const { cursor } = await searchParams;
  const { items: projects, nextCursor } = await getPlaygroundPage(cursor);

  return (
    <>
      <Header />
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl px-4 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-bold">Your playgrounds</h1>
          <p className="mt-2 text-muted-foreground">
            Create a project or continue working on an existing one.
          </p>
        </div>

        <section className="grid gap-4 md:grid-cols-2">
          <AddNewButton />
          <AddRepo />
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold">Recent projects</h2>
          {projects.length === 0 && !cursor ? (
            <EmptyState />
          ) : (
            <ProjectTable
              projects={projects}
              onUpdateProject={editProjectById}
              onDeleteProject={deleteProjectById}
              onDuplicateProject={duplicateProjectById}
            />
          )}
          <nav aria-label="Project pages" className="mt-4 flex items-center justify-between">
            {cursor ? <Link href="/dashboard" prefetch={false} className="underline">First page</Link> : <span />}
            {nextCursor && <Link href={`/dashboard?cursor=${encodeURIComponent(nextCursor)}`} prefetch={false} className="underline">Next page</Link>}
          </nav>
        </section>
      </main>
      <Footer />
    </>
  );
}
