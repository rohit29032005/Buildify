import AddNewButton from "@/modules/dashboard/components/add-new";
import AddRepo from "@/modules/dashboard/components/add-repo";
import EmptyState from "@/modules/dashboard/components/empty-state";
import ProjectTable from "@/modules/dashboard/components/project-table";
import {
  deleteProjectById,
  duplicateProjectById,
  editProjectById,
  getAllPlaygroundForUser,
} from "@/modules/dashboard/actions";
import { Header } from "@/modules/home/header";

export default async function DashboardPage() {
  const playgrounds = (await getAllPlaygroundForUser()) ?? [];
  const projects = playgrounds.map((playground) => ({
    ...playground,
    description: playground.description ?? "",
    user: {
      ...playground.user,
      name: playground.user.name ?? "User",
      image: playground.user.image ?? "",
      role: playground.user.role.toString(),
    },
  }));

  return (
    <>
      <Header />
      <main className="mx-auto w-full max-w-6xl px-4 py-10">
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
          {projects.length === 0 ? (
            <EmptyState />
          ) : (
            <ProjectTable
              projects={projects}
              onUpdateProject={editProjectById}
              onDeleteProject={deleteProjectById}
              onDuplicateProject={duplicateProjectById}
            />
          )}
        </section>
      </main>
    </>
  );
}
