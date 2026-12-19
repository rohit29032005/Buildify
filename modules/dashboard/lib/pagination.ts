export const PROJECT_PAGE_SIZE = 25;

export function decodeProjectCursor(value?: string): { createdAt: Date; id: string } | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || value.length > 512 || !/^[a-zA-Z0-9_-]+$/.test(value)) throw new Error("Invalid page cursor. Return to the first page.");
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.id !== "string" || !parsed.id || parsed.id.length > 128 || typeof parsed.createdAt !== "string") throw new Error();
    const createdAt = new Date(parsed.createdAt);
    if (!Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== parsed.createdAt) throw new Error();
    return { id: parsed.id, createdAt };
  } catch { throw new Error("Invalid page cursor. Return to the first page."); }
}
export const encodeProjectCursor = (row: { id: string; createdAt: Date }) => Buffer.from(JSON.stringify({ id: row.id, createdAt: row.createdAt.toISOString() })).toString("base64url");
