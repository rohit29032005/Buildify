import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getStarterTemplate } from "@/lib/starter-templates";
import { currentUser } from "@/modules/auth/actions";
import { withDeadline } from "@/lib/deadline";
import { enforceUserRate } from "@/lib/usage-limits";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await currentUser();
  if (!user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!id || id.length > 128) return NextResponse.json({ error: "Invalid project." }, { status: 400 });
  try {
    await enforceUserRate(user.id, "project-load", 60);
    const playground = await withDeadline(db.playground.findFirst({
    where: { id, userId: user.id },
    select: { template: true },
  }), 10_000);

  if (!playground) {
    return NextResponse.json({ error: "Playground not found" }, { status: 404 });
  }

  return NextResponse.json({
    templateJson: getStarterTemplate(playground.template),
  });
  } catch {
    return NextResponse.json({ error: "Project files are temporarily unavailable. Please try again." }, { status: 503, headers: { "Retry-After": "5" } });
  }
}
