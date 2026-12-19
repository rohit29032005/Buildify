import { db } from "@/lib/db";
import { createReadinessProbe } from "@/lib/readiness";
import { runtimeConfiguration } from "@/lib/runtime-config.cjs";
import { recordEvent } from "@/lib/telemetry";

export const dynamic = "force-dynamic";
const shared = globalThis as unknown as { vibecodeReadiness?: () => Promise<boolean> };
const probe = shared.vibecodeReadiness ??= createReadinessProbe(async () => {
  const ping = await db.$runCommandRaw({ ping: 1 });
  const hello = await db.$runCommandRaw({ hello: 1 });
  return ping.ok === 1 && typeof hello.setName === "string" && hello.isWritablePrimary === true;
});
export async function GET() {
  const ready = runtimeConfiguration().errors.length === 0 && await probe();
  if (!ready) recordEvent("readiness_failed", { component: "health" });
  return Response.json({ status: ready ? "ready" : "not_ready" }, { status: ready ? 200 : 503, headers: {
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...(ready ? {} : { "Retry-After": "5" }),
  } });
}
