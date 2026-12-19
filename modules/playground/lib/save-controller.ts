import type { TemplateFolder } from "./path-to-json";
import type { SaveResult, SaveStatus } from "./save-types";
import { withDeadline } from "@/lib/deadline";

export class SaveError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = "SaveError"; }
}

export interface SaveControllerOptions {
  revision: string | null;
  persist: (tree: TemplateFolder, revision: string | null) => Promise<SaveResult>;
  onState: (status: SaveStatus, message: string | null) => void;
  onSaved: (snapshot: TemplateFolder, revision: string) => void;
  debounceMs?: number;
  timeoutMs?: number;
  // Internal immutable stores can avoid defensive copies; other callers keep
  // the copying default and may safely reuse/mutate their input objects.
  immutableSnapshots?: boolean;
}

export function createSaveController(options: SaveControllerOptions) {
  let revision = options.revision;
  let pending: { tree: TemplateFolder; version: number } | null = null;
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let latest = 0;
  let acknowledged = 0;
  let disposed = false;
  let conflict = false;
  const notify = (state: SaveStatus, message: string | null = null) => { if (!disposed) options.onState(state, message); };
  const clearTimer = () => { if (timer) clearTimeout(timer); timer = null; };

  async function drain() {
    try {
      while (pending && !disposed) {
        clearTimer();
        const snapshot = pending;
        pending = null;
        notify("saving");
        let result: SaveResult;
        try { result = await withDeadline(options.persist(snapshot.tree, revision), options.timeoutMs); }
        catch { result = { success: false, code: "UNAVAILABLE", message: "Your changes could not be saved. Keep this tab open and try again." }; }
        if (disposed) return;
        if (!result || typeof result.success !== "boolean" || (result.success && !result.revision)) {
          result = { success: false, code: "UNAVAILABLE", message: "The save was not confirmed. Keep this tab open and try again." };
        }
        if (!result.success) {
          clearTimer();
          pending ??= snapshot;
          conflict = result.code === "CONFLICT";
          notify(conflict ? "conflict" : "error", result.message);
          throw new SaveError(result.code, result.message);
        }
        revision = result.revision;
        acknowledged = snapshot.version;
        options.onSaved(snapshot.tree, revision);
      }
      if (!disposed) notify(acknowledged === latest ? "saved" : "unsaved");
    } finally { running = null; }
  }

  function flush(): Promise<void> {
    clearTimer();
    if (disposed) return Promise.reject(new SaveError("CLOSED", "This project is no longer open."));
    if (conflict) return Promise.reject(new SaveError("CONFLICT", "Download your draft or reload the saved version before continuing."));
    if (running) return running;
    if (!pending) return Promise.resolve();
    running = Promise.resolve().then(drain);
    return running;
  }

  return {
    enqueue(tree: TemplateFolder) {
      if (disposed) return;
      pending = { tree: options.immutableSnapshots ? tree : structuredClone(tree), version: ++latest };
      clearTimer();
      if (conflict) return;
      notify(running ? "saving" : "unsaved");
      timer = setTimeout(() => { void flush().catch(() => {}); }, options.debounceMs ?? 1200);
    },
    flush,
    isDirty: () => latest !== acknowledged,
    getRevision: () => revision,
    dispose() { disposed = true; clearTimer(); pending = null; },
  };
}
