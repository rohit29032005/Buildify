import { NextRequest, NextResponse } from "next/server";
import { startAccountLink } from "@/modules/auth/lib/start-account-link";
import { recordEvent } from "@/lib/telemetry";

export async function POST(request: NextRequest, context: { params: Promise<{ provider: string }> }) {
  // Linking changes who can sign in. Require an explicit same-origin form POST.
  if (request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { provider } = await context.params;
  if (provider !== "github" && provider !== "google") return NextResponse.json({ error: "Unsupported provider" }, { status: 400 });
  try {
    const destination = await startAccountLink(provider);
    return NextResponse.redirect(destination, 303);
  } catch {
    recordEvent("auth_error", { component: "auth" });
    return NextResponse.redirect(new URL("/settings?linkError=unavailable#connected-accounts", request.url), 303);
  }
}
