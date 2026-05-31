import PlaygroundWorkspace from "@/modules/playground/components/playground-workspace";

export default async function PlaygroundPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PlaygroundWorkspace playgroundId={id} />;
}
