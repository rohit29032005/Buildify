import { useState, useEffect, useCallback, useRef } from "react";
import type { TemplateFolder } from "../lib/path-to-json";
import { getPlaygroundById, SaveUpdatedCode } from "../actions";
import { parseSavedTemplate, normalizeTemplateTree } from "../lib/project-tree";
import type { SaveResult } from "../lib/save-types";
import { withDeadline } from "@/lib/deadline";

interface PlaygroundData { id: string; title: string; }

export function usePlayground(id: string) {
  const [playgroundData, setPlaygroundData] = useState<PlaygroundData | null>(null);
  const [templateData, setTemplateData] = useState<TemplateFolder | null>(null);
  const [revision, setRevision] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const pending = useRef<AbortController | null>(null);

  const loadPlayground = useCallback(async () => {
    const request = ++requestId.current;
    pending.current?.abort();
    const controller = new AbortController(); pending.current = controller;
    setIsLoading(true);
    setError(null);
    setTemplateData(null);
    try {
      const data = await withDeadline(getPlaygroundById(id), 20_000, controller.signal);
      if (!data) throw new Error("Project not found or your session has expired.");
      const saved = data.templateFiles[0];
      let tree: TemplateFolder;
      if (saved) tree = parseSavedTemplate(saved.content);
      else if (data.starterFiles) tree = normalizeTemplateTree(data.starterFiles);
      else {
        const response = await fetch(`/api/template/${encodeURIComponent(id)}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]), cache: "no-store" });
        if (!response.ok) throw new Error("The starter files could not be loaded.");
        const starter = await response.json();
        tree = normalizeTemplateTree(starter.templateJson);
      }
      if (request !== requestId.current) return;
      setPlaygroundData({ id: data.id, title: data.title });
      setTemplateData(tree);
      setRevision(saved?.revision ?? null);
    } catch (failure) {
      if (request === requestId.current) setError(failure instanceof Error ? failure.message : "Project could not be loaded.");
    } finally {
      if (request === requestId.current) setIsLoading(false);
    }
  }, [id]);

  const invalidateRequests = useCallback(() => { requestId.current++; pending.current?.abort(); pending.current = null; }, []);
  useEffect(() => {
    void loadPlayground();
    return invalidateRequests;
  }, [loadPlayground, invalidateRequests]);

  // Persistence never replaces the current draft with an older acknowledged snapshot.
  const saveTemplateData = useCallback((data: TemplateFolder, expectedRevision: string | null): Promise<SaveResult> =>
    SaveUpdatedCode(id, data, expectedRevision), [id]);

  return { playgroundData, templateData, revision, isLoading, error, loadPlayground, saveTemplateData };
}
