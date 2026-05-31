import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getStarterTemplate } from "@/lib/starter-templates";
import { currentUser } from "@/modules/auth/actions";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await currentUser();
  if (!user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const playground = await db.playground.findFirst({
    where: { id, userId: user.id },
    select: { template: true },
  });

  if (!playground) {
    return NextResponse.json({ error: "Playground not found" }, { status: 404 });
  }

  return NextResponse.json({
    templateJson: getStarterTemplate(playground.template),
  });
}
