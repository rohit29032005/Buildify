import "server-only";
import { db } from "@/lib/db";
import { withDeadline } from "./deadline";
import { recordEvent } from "./telemetry";

interface ExportOwner { id: string; sessionVersion?: number; }
const encoder = new TextEncoder();

// One saved project per pull keeps code payloads bounded without assembling an
// entire account in memory. Each record is a line of JSON, including a terminal
// completion marker. A failed/interrupted stream is explicitly incomplete.
export function accountExport(owner: ExportOwner, requestSignal: AbortSignal) {
  const stop = new AbortController();
  const signal = AbortSignal.any([requestSignal, stop.signal, AbortSignal.timeout(180_000)]);
  function read<T>(work: PromiseLike<T>): Promise<T> { return withDeadline(Promise.resolve(work), 10_000, signal); }
  async function authorize() {
    signal.throwIfAborted();
    const current = await read(db.user.findUnique({ where: { id: owner.id }, select: { id: true, disabled: true, sessionVersion: true } }));
    if (!current || current.disabled === true || (current.sessionVersion ?? 0) !== (owner.sessionVersion ?? 0)) throw new Error("Session changed");
  }
  async function* records(): AsyncGenerator<unknown, void, unknown> {
    await authorize();
    const profile = await read(db.user.findUnique({ where: { id: owner.id }, select: { id: true, name: true, email: true, image: true, createdAt: true, updatedAt: true } }));
    if (!profile) throw new Error("Account unavailable");
    yield { type: "profile", format: "vibecode-account-v1", exportedAt: new Date().toISOString(), profile };
    let cursor: string | undefined;
    do {
      await authorize();
      const items: Array<{ id: string }> = await read(db.account.findMany({ where: { userId: owner.id, ...(cursor ? { id: { gt: cursor } } : {}) }, orderBy: { id: "asc" }, take: 50,
        select: { id: true, provider: true, providerAccountId: true, type: true } }));
      if (!items.length) break;
      yield { type: "linkedAccounts", items }; cursor = items.at(-1)!.id;
    } while (true);
    cursor = undefined;
    do {
      await authorize();
      const items: Array<{ id: string }> = await read(db.playground.findMany({ where: { userId: owner.id, ...(cursor ? { id: { gt: cursor } } : {}) }, orderBy: { id: "asc" }, take: 1,
        select: { id: true, title: true, description: true, template: true, createdAt: true, updatedAt: true,
          templateFiles: { select: { content: true, revision: true, updatedAt: true } },
          Starmark: { where: { userId: owner.id }, select: { isMarked: true } } } }));
      if (!items.length) break;
      yield { type: "project", project: items[0] }; cursor = items[0].id;
    } while (true);
    cursor = undefined;
    do {
      await authorize();
      const items: Array<{ id: string }> = await read(db.chatMessage.findMany({ where: { userId: owner.id, ...(cursor ? { id: { gt: cursor } } : {}) }, orderBy: { id: "asc" }, take: 50,
        select: { id: true, role: true, content: true, createdAt: true } }));
      if (!items.length) break;
      yield { type: "messages", items }; cursor = items.at(-1)!.id;
    } while (true);
    await authorize();
    yield { type: "complete", format: "vibecode-account-v1" };
  }
  const iterator = records();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await iterator.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(JSON.stringify(next.value) + "\n"));
      } catch {
        if (!requestSignal.aborted && !stop.signal.aborted) recordEvent("export_incomplete", { component: "export" });
        if (!stop.signal.aborted) {
          if (!requestSignal.aborted) controller.enqueue(encoder.encode(JSON.stringify({ type: "error", message: "Export incomplete. Sign in again and retry. Your saved data was not changed." }) + "\n"));
          controller.close();
        }
        stop.abort();
      }
    },
    async cancel() { stop.abort(); await iterator.return(undefined); },
  });
}
