import { useEffect, useMemo, useRef } from "react";
import { createSaveController, SaveError, type SaveControllerOptions } from "../lib/save-controller";
import type { TemplateFolder } from "../lib/path-to-json";

// The effect owns each controller. React's setup/cleanup/setup replay must
// create a fresh controller rather than reuse one that was already disposed.
export function useSaveController({ revision, persist, onState, onSaved, debounceMs, timeoutMs, immutableSnapshots }: SaveControllerOptions) {
  const active = useRef<ReturnType<typeof createSaveController> | null>(null);
  useEffect(() => {
    const controller = createSaveController({ revision, persist, onState, onSaved, debounceMs, timeoutMs, immutableSnapshots });
    active.current = controller;
    onState("saved", null);
    return () => {
      controller.dispose();
      if (active.current === controller) active.current = null;
    };
  }, [revision, persist, onState, onSaved, debounceMs, timeoutMs, immutableSnapshots]);

  return useMemo(() => ({
    enqueue: (tree: TemplateFolder) => active.current?.enqueue(tree),
    flush: () => active.current?.flush() ?? Promise.reject(new SaveError("CLOSED", "This project is no longer open.")),
    isDirty: () => active.current?.isDirty() ?? false,
    getRevision: () => active.current?.getRevision() ?? null,
  }), []);
}
