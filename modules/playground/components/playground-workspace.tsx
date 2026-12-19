"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowLeft, Check, Download, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { usePlayground } from "@/modules/playground/hooks/usePlayground";
import { useFileExplorer } from "@/modules/playground/hooks/useFileExplorer";
import type { TemplateFile, TemplateFolder } from "@/modules/playground/lib/path-to-json";
import { TemplateFileTree } from "./playground-explorer";
import { flattenFiles, findFileByPath, parseSavedTemplate, PROJECT_LIMITS, updateFileAtPath } from "../lib/project-tree";
import { useSaveController } from "../hooks/useSaveController";
import type { SaveResult, SaveStatus } from "../lib/save-types";
import { useWebContainer } from "@/modules/webcontainers/hooks/useWebContainer";
import WebContainerPreview from "@/modules/webcontainers/components/webcontainer-preview";
import AIBuilderPanel, { type AIFileChange, type AIProjectFile } from "./ai-builder-panel";
import { useProjectDrafts } from "../hooks/useProjectDrafts";
import { downloadDraft } from "../lib/download-draft";
import { selectAiContext } from "../lib/ai-context";

const PlaygroundEditor = dynamic(() => import("./playground-editor").then((module) => module.PlaygroundEditor), { ssr: false, loading: () => <div className="p-4">Loading editor...</div> });
const noop = () => undefined;

export default function PlaygroundWorkspace({ playgroundId }: { playgroundId: string }) {
  const { data: session, status } = useSession();
  if (status === "loading") return <main id="main-content" tabIndex={-1} role="status" className="p-8">Loading your session...</main>;
  if (!session?.user?.id) {
    return <main id="main-content" tabIndex={-1} className="space-y-3 p-8"><p role="alert">Your session has expired. Sign in with the same account to save again or recover its browser drafts.</p><Link href="/auth/sign-in" className="underline">Sign in</Link></main>;
  }
  return <ScopedPlayground key={session.user.id + ":" + playgroundId} ownerId={session.user.id} playgroundId={playgroundId} />;
}

function ScopedPlayground({ ownerId, playgroundId }: { ownerId: string; playgroundId: string }) {
  const loaded = usePlayground(playgroundId);
  const recovery = useProjectDrafts(ownerId, playgroundId);
  const explorer = useFileExplorer();
  const { setScope, resetScope, setTemplateData, openFile } = explorer;

  useEffect(() => {
    setScope(ownerId, playgroundId);
    if (loaded.templateData) {
      setTemplateData(loaded.templateData);
      const first = flattenFiles(loaded.templateData)[0];
      if (first) openFile(first.file, first.path);
    }
    return () => resetScope(ownerId, playgroundId);
  }, [ownerId, playgroundId, loaded.templateData, setScope, resetScope, setTemplateData, openFile]);

  if (loaded.error) {
    return <main id="main-content" tabIndex={-1} className="flex min-h-screen flex-col items-center justify-center gap-4 p-4">
      <p role="alert">{loaded.error}</p><Button asChild><Link href="/dashboard">Back to dashboard</Link></Button>
      <Button onClick={() => void loaded.loadPlayground()}>Retry loading</Button>
      {recovery.drafts.map((draft) => <Button key={draft.id} variant="outline" onClick={() => downloadDraft(draft.tree)}>Download browser recovery copy ({new Date(draft.updatedAt).toLocaleString()})</Button>)}
      {recovery.error && <p role="alert">{recovery.error}</p>}
    </main>;
  }
  if (loaded.isLoading || explorer.ownerId !== ownerId || explorer.playgroundId !== playgroundId || !explorer.templateData) {
    return <main id="main-content" tabIndex={-1} role="status" className="flex h-screen items-center justify-center">Loading playground...</main>;
  }

  return <EditorWorkspace ownerId={ownerId} playgroundId={playgroundId}
    title={loaded.playgroundData?.title ?? "Playground"} templateData={explorer.templateData}
    revision={loaded.revision} persist={loaded.saveTemplateData} reload={loaded.loadPlayground} recovery={recovery} />;
}

interface WorkspaceProps {
  ownerId: string; playgroundId: string; title: string; templateData: TemplateFolder; revision: string | null;
  persist: (tree: TemplateFolder, revision: string | null) => Promise<SaveResult>;
  reload: () => Promise<void>;
  recovery: ReturnType<typeof useProjectDrafts>;
}

function EditorWorkspace({ ownerId, playgroundId, title, templateData, revision, persist, reload, recovery }: WorkspaceProps) {
  const router = useRouter();
  const explorer = useFileExplorer();
  const activeFile = explorer.openFiles.find((file) => file.id === explorer.activeFileId);
  const container = useWebContainer();
  const [saveState, setSaveState] = useState<SaveStatus>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [panel, setPanel] = useState<"code" | "preview" | "ai">("code");
  const importInput = useRef<HTMLInputElement>(null);
  const recoveredCopy = useRef<{ id: string; tree: TemplateFolder } | null>(null);
  const journal = recovery.journal;
  const removeRecovery = recovery.remove;
  const markFilesSaved = explorer.markFilesSaved;
  const onSaveState = useCallback((state: SaveStatus, message: string | null) => {
    setSaveState(state); setSaveError(message);
  }, []);
  const onSaved = useCallback((snapshot: TemplateFolder, savedRevision: string) => {
    const current = useFileExplorer.getState();
    if (current.ownerId === ownerId && current.playgroundId === playgroundId) markFilesSaved(snapshot);
    journal.acknowledge(snapshot, savedRevision);
    if (recoveredCopy.current && JSON.stringify(snapshot) === JSON.stringify(recoveredCopy.current.tree)) {
      const id = recoveredCopy.current.id; recoveredCopy.current = null;
      void removeRecovery(id).catch(() => toast.error("The saved recovery copy could not be removed from this browser."));
    }
  }, [ownerId, playgroundId, markFilesSaved, journal, removeRecovery]);
  const controller = useSaveController({ revision, persist, onState: onSaveState, onSaved, immutableSnapshots: true });
  const currentRevision = controller.getRevision() ?? revision;

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (controller.isDirty()) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [controller]);

  useEffect(() => {
    const protectLink = (event: MouseEvent) => {
      if (!controller.isDirty() || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement) || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;
      const target = new URL(anchor.href, window.location.href);
      if (target.origin !== window.location.origin || target.pathname === window.location.pathname) return;
      event.preventDefault(); event.stopPropagation();
      void (async () => {
        try { await controller.flush(); router.push(target.pathname + target.search + target.hash); }
        catch { toast.error("Your changes are not saved. Download your draft or retry before leaving."); }
      })();
    };
    document.addEventListener("click", protectLink, true);
    return () => document.removeEventListener("click", protectLink, true);
  }, [controller, router]);

  const queueDraft = useCallback((tree: TemplateFolder) => {
    journal.stage(tree, controller.getRevision());
    controller.enqueue(tree);
  }, [journal, controller]);

  const activePath = activeFile?.id;
  const writePreviewFile = container.writeFileSync;
  const syncPreview = container.syncProject;
  const handleContentChange = useCallback((content: string) => {
    if (!activePath) return;
    const scope = useFileExplorer.getState();
    if (scope.ownerId !== ownerId || scope.playgroundId !== playgroundId || scope.activeFileId !== activePath) return;
    scope.updateFileContent(activePath, content);
    const current = useFileExplorer.getState().templateData;
    if (current === scope.templateData) return;
    if (current) queueDraft(current);
    void writePreviewFile(activePath, content).catch(() => toast.error("Preview could not be updated. Your draft is still in the editor.", { id: "preview-sync" }));
  }, [activePath, queueDraft, writePreviewFile, ownerId, playgroundId]);

  const saveChanges = async () => {
    try { await controller.flush(); }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : "Changes could not be saved."); }
  };

  const leaveProject = async () => {
    try {
      if (controller.isDirty()) await controller.flush();
      router.push("/dashboard");
    } catch { toast.error("Your changes are not saved. Download your draft or retry before leaving."); }
  };

  const applyAIChanges = useCallback(async (changes: AIFileChange[], base: AIProjectFile[]) => {
    const current = useFileExplorer.getState().templateData;
    const scope = useFileExplorer.getState();
    if (scope.ownerId !== ownerId || scope.playgroundId !== playgroundId) throw new Error("This project is no longer open.");
    if (!current || changes.length === 0) throw new Error("No changes to apply.");
    const originals = new Map(base.map((file) => [file.path, file.content]));
    let next = current;
    for (const change of changes) {
      if (findFileByPath(current, change.path)?.content !== originals.get(change.path)) {
        throw new Error("A proposed file changed while AI was generating. Generate again before applying.");
      }
      next = updateFileAtPath(next, change.path, change.content);
    }
    scope.setTemplateData(next);
    scope.closeAllFiles();
    const first = findFileByPath(next, changes[0].path);
    if (first) scope.openFile(first, changes[0].path);
    queueDraft(next);
    await controller.flush();
    const latest = useFileExplorer.getState();
    if (latest.ownerId === ownerId && latest.playgroundId === playgroundId && latest.templateData) await syncPreview(latest.templateData);
  }, [controller, syncPreview, queueDraft, ownerId, playgroundId]);
  const getAiFiles = useCallback(() => {
    const state = useFileExplorer.getState();
    return state.ownerId === ownerId && state.playgroundId === playgroundId && state.templateData ? selectAiContext(state.templateData, state.activeFileId) : [];
  }, [ownerId, playgroundId]);

  const downloadCurrent = () => {
    const tree = useFileExplorer.getState().templateData;
    if (tree) downloadDraft(tree);
  };

  const restoreTree = (tree: TemplateFolder, sourceId?: string) => {
    const scope = useFileExplorer.getState();
    if (scope.ownerId !== ownerId || scope.playgroundId !== playgroundId) throw new Error("This project is no longer open.");
    if (saveState === "conflict") throw new Error("Reload the saved version before restoring a draft. Download the current draft first.");
    if (controller.isDirty() && !window.confirm("Replace these unsaved edits? Download your current draft first if you want to keep it.")) return;
    explorer.setTemplateData(tree); explorer.closeAllFiles();
    const first = flattenFiles(tree)[0];
    if (first) explorer.openFile(first.file, first.path);
    recoveredCopy.current = sourceId ? { id: sourceId, tree } : null;
    queueDraft(tree);
    toast.message("Draft restored.");
    void syncPreview(tree).catch(() => toast.error("Restart the preview to load the restored files.", { id: "preview-sync" }));
  };

  const saveTree = useCallback(async (tree: TemplateFolder) => { queueDraft(tree); await controller.flush(); }, [queueDraft, controller]);
  const runFileChange = useCallback((operation: () => Promise<void>) => {
    const before = useFileExplorer.getState().templateData;
    void operation().catch((failure) => {
      toast.error(failure instanceof Error ? failure.message : "The file operation could not be completed.");
    }).finally(() => {
      const state = useFileExplorer.getState();
      if (state.ownerId === ownerId && state.playgroundId === playgroundId && state.templateData && state.templateData !== before) {
        void syncPreview(state.templateData).catch(() => toast.error("Restart the preview to load the changed files.", { id: "preview-sync" }));
      }
    });
  }, [ownerId, playgroundId, syncPreview]);
  const fileActions = useMemo(() => ({
    onAddFile: (file: TemplateFile, parent: string) => runFileChange(() => useFileExplorer.getState().handleAddFile(file, parent, async () => {}, null, saveTree)),
    onAddFolder: (folder: TemplateFolder, parent: string) => runFileChange(() => useFileExplorer.getState().handleAddFolder(folder, parent, null, saveTree)),
    onDeleteFile: (file: TemplateFile, parent: string) => runFileChange(() => useFileExplorer.getState().handleDeleteFile(file, parent, saveTree)),
    onDeleteFolder: (folder: TemplateFolder, parent: string) => runFileChange(() => useFileExplorer.getState().handleDeleteFolder(folder, parent, saveTree)),
    onRenameFile: (file: TemplateFile, name: string, extension: string, parent: string) => runFileChange(() => useFileExplorer.getState().handleRenameFile(file, name, extension, parent, saveTree)),
    onRenameFolder: (folder: TemplateFolder, name: string, parent: string) => runFileChange(() => useFileExplorer.getState().handleRenameFolder(folder, name, parent, saveTree)),
  }), [runFileChange, saveTree]);

  const reloadSaved = async () => {
    if (controller.isDirty() && !window.confirm("Reload the saved version and discard these unsaved edits? Download your draft first if you want to keep it.")) return;
    await reload();
  };

  return <SidebarProvider>
    <div className="flex h-dvh min-h-0 w-full flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => void leaveProject()} aria-label="Back to dashboard"><ArrowLeft /></Button>
          <SidebarTrigger aria-label="Toggle files explorer" className="md:hidden" />
          <div className="min-w-0"><h1 className="max-w-64 truncate font-semibold">{title}</h1><p className="text-xs text-muted-foreground">Code editor</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span role="status" className="flex items-center gap-1 text-xs text-muted-foreground">
            {saveState === "saving" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
            {saveState === "saved" ? "Saved" : saveState === "saving" ? "Saving..." : saveState === "conflict" ? "Save conflict" : saveState === "error" ? "Not saved" : "Unsaved changes"}
          </span>
          <Button onClick={() => void saveChanges()} disabled={saveState === "saved" || saveState === "saving" || saveState === "conflict"}>
            <Save className="mr-2 h-4 w-4" />{saveState === "error" ? "Retry save" : "Save"}
          </Button>
          <Button variant="outline" onClick={downloadCurrent}><Download className="mr-2 h-4 w-4" />Download</Button>
          <Button variant="outline" onClick={() => importInput.current?.click()}>Import draft</Button>
          <input ref={importInput} type="file" accept="application/json,.json" className="hidden" aria-label="Import project draft" onChange={(event) => {
            const file = event.target.files?.[0]; event.target.value = "";
            if (!file) return;
            if (file.size > PROJECT_LIMITS.maxProjectBytes * 2) { toast.error("This draft file is too large."); return; }
            void file.text().then((text) => restoreTree(parseSavedTemplate(text))).catch(() => toast.error("This draft could not be imported. Check the file format and project size."));
          }} />
        </div>
      </header>
      <nav aria-label="Workspace panels" className="flex shrink-0 gap-2 border-b p-2 xl:hidden">
        <Button size="sm" variant={panel === "code" ? "default" : "outline"} aria-pressed={panel === "code"} aria-controls="workspace-code" onClick={() => setPanel("code")}>Code</Button>
        <Button size="sm" variant={panel === "preview" ? "default" : "outline"} aria-pressed={panel === "preview"} aria-controls="workspace-preview" onClick={() => setPanel("preview")}>Preview</Button>
        <Button size="sm" variant={panel === "ai" ? "default" : "outline"} aria-pressed={panel === "ai"} aria-controls="workspace-ai" onClick={() => setPanel("ai")}>AI</Button>
      </nav>
      {saveError && <div role="alert" className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-destructive/10 px-4 py-2 text-sm">
        <p>{saveError}</p><div className="flex shrink-0 gap-2">
          <Button variant="outline" size="sm" onClick={downloadCurrent}><Download className="mr-2 h-4 w-4" />Download draft</Button>
          {saveState === "conflict" && <Button variant="outline" size="sm" onClick={() => void reloadSaved()}>Reload saved version</Button>}
        </div>
      </div>}
      {recovery.error && <p role="alert" className="border-b bg-amber-500/10 px-4 py-2 text-sm">{recovery.error}</p>}
      {recovery.drafts.length > 0 && <div className="max-h-40 overflow-y-auto border-b px-4 py-2 text-sm">
        <p>Browser recovery copies are available for this project.</p>
        {recovery.drafts.map((draft) => <div key={draft.id} className="flex items-center gap-2 py-1">
          <span>{new Date(draft.updatedAt).toLocaleString()}</span>
          <Button size="sm" variant="outline" disabled={draft.baseRevision !== currentRevision || saveState === "saving" || saveState === "conflict"} onClick={() => {
            try { restoreTree(draft.tree, draft.id); } catch (failure) { toast.error((failure as Error).message); }
          }}>Restore</Button>
          <Button size="sm" variant="outline" onClick={() => downloadDraft(draft.tree)}>Download copy</Button>
          <Button size="sm" variant="ghost" onClick={() => {
            if (window.confirm("Discard this browser recovery copy?")) void recovery.remove(draft.id).catch(() => toast.error("The recovery copy could not be removed."));
          }}>Discard</Button>
          {draft.baseRevision !== currentRevision && <span>The saved project changed; download this copy to merge it.</span>}
        </div>)}
      </div>}
      <div className="flex min-h-0 flex-1">
        <TemplateFileTree data={explorer.explorerTree ?? templateData} selectedPath={activePath} onFileSelect={explorer.openFile} {...fileActions} />
        <main id="main-content" tabIndex={-1} className="flex min-h-0 min-w-0 flex-1">
          <section id="workspace-code" aria-label="Code editor" className={`${panel === "code" ? "flex" : "hidden"} min-h-0 min-w-0 flex-1 flex-col border-r bg-[#0D1117] xl:flex`}>
            {activeFile ? <PlaygroundEditor activeFile={activeFile} content={explorer.editorContent}
              modelPath={`inmemory://editor/${encodeURIComponent(ownerId)}/${encodeURIComponent(playgroundId)}/${activeFile.id}`}
              onContentChange={handleContentChange} suggestion={null} suggestionLoading={false} suggestionPosition={null}
              onAcceptSuggestion={noop} onRejectSuggestion={noop} onTriggerSuggestion={noop} /> :
              <div className="flex h-full items-center justify-center text-muted-foreground">Select a file to begin editing.</div>}
          </section>
          <section id="workspace-preview" aria-label="Project preview" className={`${panel === "preview" ? "flex" : "hidden"} min-h-0 min-w-0 flex-1 flex-col bg-background xl:flex`}>
            <WebContainerPreview templateData={templateData} serverUrl={container.serverUrl}
              isLoading={container.isLoading} error={container.error} instance={container.instance} writeFileSync={container.writeFileSync}
              mountProject={container.mountProject} restart={container.restart} pause={container.destory} enabled={container.enabled} />
          </section>
          <div id="workspace-ai" className={`${panel === "ai" ? "flex" : "hidden"} min-h-0 min-w-0 flex-1 xl:flex xl:w-80 xl:flex-none`}>
            <AIBuilderPanel projectId={playgroundId} getFiles={getAiFiles} onApply={applyAIChanges} />
          </div>
        </main>
      </div>
    </div>
  </SidebarProvider>;
}
