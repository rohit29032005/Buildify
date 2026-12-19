import { currentUser } from "@/modules/auth/actions";
import { accountExport } from "@/lib/account-export";
import { takeQuota, usageTransaction, UsageLimitError } from "@/lib/usage-limits";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const user = await currentUser();
    if (!user?.id) return Response.json({ error: "Please sign in before exporting your data." }, { status: 401 });
    await usageTransaction(async (tx) => {
      await takeQuota(tx, "account-export-hour", user.id, 3_600_000, 2, Date.now(), "Two exports were requested this hour. Please try again later.");
      await takeQuota(tx, "account-export-global-hour", "global", 3_600_000, 10, Date.now(), "Exports are busy. Please try again later.");
    });
    return new Response(accountExport(user, request.signal), { headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Content-Disposition": 'attachment; filename="vibecode-account.jsonl"',
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    return Response.json({ error: error instanceof UsageLimitError ? error.message : "Export is temporarily unavailable. Please try again." }, {
      status: error instanceof UsageLimitError ? 429 : 503,
      headers: { "Cache-Control": "private, no-store", ...(error instanceof UsageLimitError ? { "Retry-After": String(error.retryAfter) } : {}) },
    });
  }
}
