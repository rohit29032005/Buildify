import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { browserDraftStorage, type ProjectDraft } from "../lib/draft-storage";
import { createDraftJournal } from "../lib/draft-journal";
import type { TemplateFolder } from "../lib/path-to-json";

export function useProjectDrafts(ownerId: string, projectId: string) {
  const [drafts, setDrafts] = useState<ProjectDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const active = useRef<ReturnType<typeof createDraftJournal> | null>(null);
  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current++; }, []);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    try {
      const records = await browserDraftStorage.list(ownerId, projectId);
      if (generation.current === request) { setDrafts(records); setError(null); }
    } catch {
      if (generation.current === request) setError("Browser recovery copies could not be loaded. You can still download your current draft.");
    }
  }, [ownerId, projectId]);
  useEffect(() => {
    const journal = createDraftJournal({ ownerId, projectId, id: crypto.randomUUID(), storage: browserDraftStorage, onError: setWriteError, immutableSnapshots: true, coalesceMs: 250 });
    active.current = journal;
    void refresh();
    const protect = () => { void journal.flush().catch(() => {}); };
    const onVisibility = () => { if (document.visibilityState === "hidden") protect(); };
    window.addEventListener("pagehide", protect);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      invalidate();
      window.removeEventListener("pagehide", protect);
      document.removeEventListener("visibilitychange", onVisibility);
      journal.dispose();
      if (active.current === journal) active.current = null;
    };
  }, [ownerId, projectId, refresh, invalidate]);
  const remove = useCallback(async (id: string) => {
    await browserDraftStorage.remove(id, ownerId, projectId);
    setDrafts((records) => records.filter((record) => record.id !== id));
  }, [ownerId, projectId]);
  const journal = useMemo(() => ({
    stage: (tree: TemplateFolder, revision: string | null) => active.current?.stage(tree, revision),
    acknowledge: (tree: TemplateFolder, revision: string) => active.current?.acknowledge(tree, revision),
    flush: () => active.current?.flush() ?? Promise.resolve(),
  }), []);
  return { drafts, error: writeError ?? error, refresh, remove, journal };
}
