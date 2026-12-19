import type { TemplateFolder } from "./path-to-json";
import { draftScope, type DraftStorage, type ProjectDraft } from "./draft-storage";

interface Options {
  storage: DraftStorage;
  ownerId: string;
  projectId: string;
  id: string;
  onError: (message: string | null) => void;
  immutableSnapshots?: boolean;
  coalesceMs?: number;
}

// Each mounted workspace has its own record. Two tabs cannot overwrite each
// other's recovery copy. Writes finish after unmount, without updating its UI.
export function createDraftJournal(options: Options) {
  let latest: ProjectDraft | null = null;
  let pending: { record: ProjectDraft | null } | null = null;
  let running: Promise<void> | null = null;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let urgent = false;
  let failed = false;
  const notify = (message: string | null) => { if (!disposed) options.onError(message); };

  function flush(): Promise<void> {
    if (timer) { clearTimeout(timer); timer = null; }
    urgent = true;
    return run();
  }

  function run(): Promise<void> {
    if (running) return running;
    if (!pending) return Promise.resolve();
    failed = false;
    running = Promise.resolve().then(async () => {
      while (pending) {
        const operation = pending;
        pending = null;
        try {
          if (operation.record) await options.storage.put(operation.record);
          else await options.storage.remove(options.id, options.ownerId, options.projectId);
          notify(null);
          if (!urgent && (options.coalesceMs ?? 0) > 0) break;
        } catch {
          failed = true;
          pending ??= operation;
          notify("Browser draft recovery is unavailable. Download your draft if it cannot be saved to the server.");
          throw new Error("Your browser recovery copy could not be saved.");
        }
      }
    }).finally(() => { running = null; urgent = false; if (pending && !failed) queue(); });
    return running;
  }

  function queue() {
    if (running || timer) return;
    if (disposed || !(options.coalesceMs ?? 0)) { void run().catch(() => {}); return; }
    timer = setTimeout(() => { timer = null; void run().catch(() => {}); }, options.coalesceMs);
  }
  return {
    stage(tree: TemplateFolder, baseRevision: string | null) {
      if (disposed) return;
      latest = { id: options.id, ownerId: options.ownerId, projectId: options.projectId,
        scope: draftScope(options.ownerId, options.projectId), tree: options.immutableSnapshots ? tree : structuredClone(tree), baseRevision, updatedAt: Date.now() };
      pending = { record: latest }; queue();
    },
    acknowledge(snapshot: TemplateFolder, revision: string) {
      if (!latest || disposed) return;
      if (JSON.stringify(snapshot) === JSON.stringify(latest.tree)) latest = null;
      else latest = { ...latest, baseRevision: revision };
      pending = { record: latest }; queue();
    },
    flush,
    dispose() { disposed = true; void flush().catch(() => {}); },
  };
}
