import { useState, useEffect, useCallback, useRef } from "react";
import type { WebContainer } from "@webcontainer/api";
import type { TemplateFolder } from "@/modules/playground/lib/path-to-json";
import { createExclusiveRuntime } from "../lib/lifecycle";
import { createRuntimeFilesystem } from "../lib/runtime-filesystem";

const acquireRuntime = createExclusiveRuntime(async () => (await import("@webcontainer/api")).WebContainer.boot());

export function useWebContainer() {
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [instance, setInstance] = useState<WebContainer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [enabled, setEnabled] = useState(true);
  const release = useRef<(() => void) | null>(null);
  const filesystem = useRef<ReturnType<typeof createRuntimeFilesystem> | null>(null);
  useEffect(() => {
    if (!enabled) { setInstance(null); setIsLoading(false); return; }
    setInstance(null); setIsLoading(true); setError(null);
    const cancel = acquireRuntime(
      (runtime) => { clearTimeout(timer); filesystem.current = createRuntimeFilesystem(runtime, () => setError("Preview synchronization stopped. Restart the preview; your project is still in the editor.")); setInstance(runtime); setIsLoading(false); },
      () => { clearTimeout(timer); setError("The preview could not be started. Retry to create a fresh preview."); setIsLoading(false); },
    );
    const timer = setTimeout(() => { cancel(); setError("Preview initialization timed out. Retry, or reload this page if initialization remains stuck. Keep a downloaded copy of unsaved work."); setIsLoading(false); }, 30_000);
    release.current = cancel;
    return () => { clearTimeout(timer); filesystem.current?.dispose(); filesystem.current = null; cancel(); if (release.current === cancel) release.current = null; };
  }, [attempt, enabled]);

  const writeFileSync = useCallback(async (path: string, content: string) => {
    if (!filesystem.current) return;
    await filesystem.current.write(path, content);
  }, []);

  const mountProject = useCallback(async (tree: TemplateFolder) => {
    if (!filesystem.current) throw new Error("The preview is unavailable.");
    await filesystem.current.mount(tree);
  }, []);
  const syncProject = useCallback(async (tree: TemplateFolder) => { if (filesystem.current) await filesystem.current.sync(tree); }, []);

  const restart = useCallback(() => {
    filesystem.current?.dispose(); filesystem.current = null; release.current?.(); release.current = null;
    setInstance(null); setEnabled(true); setAttempt((value) => value + 1);
  }, []);
  const destory = useCallback(() => {
    filesystem.current?.dispose(); filesystem.current = null; release.current?.(); release.current = null; setInstance(null); setEnabled(false); setError(null);
  }, []);
  return { serverUrl: null, isLoading, error, instance, writeFileSync, mountProject, syncProject, restart, destory, enabled };
}
