"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SidebarProvider } from "@/components/ui/sidebar";
import { usePlayground } from "@/modules/playground/hooks/usePlayground";
import { useFileExplorer } from "@/modules/playground/hooks/useFileExplorer";
import type { TemplateFile, TemplateFolder } from "@/modules/playground/lib/path-to-json";
import { TemplateFileTree } from "./playground-explorer";
import { PlaygroundEditor } from "./playground-editor";
import { findFilePath } from "@/modules/playground/lib";
import { useWebContainer } from "@/modules/webcontainers/hooks/useWebContainer";
import WebContainerPreview from "@/modules/webcontainers/components/webcontainer-preview";
import AIBuilderPanel, { type AIFileChange } from "./ai-builder-panel";

export default function PlaygroundWorkspace({
  playgroundId,
}: {
  playgroundId: string;
}) {
  const { playgroundData, templateData, isLoading, error, saveTemplateData } =
    usePlayground(playgroundId);
  const explorer = useFileExplorer();
  const { openFile, setPlaygroundId, setTemplateData } = explorer;

  useEffect(() => {
    setPlaygroundId(playgroundId);
  }, [playgroundId, setPlaygroundId]);

  useEffect(() => {
    setTemplateData(templateData);
    const firstFile = templateData ? findFirstFile(templateData) : undefined;
    if (firstFile && explorer.openFiles.length === 0) {
      openFile(firstFile);
    }
  }, [explorer.openFiles.length, openFile, setTemplateData, templateData]);

  if (isLoading) {
    return <div className="flex h-screen items-center justify-center">Loading playground...</div>;
  }

  if (error || !templateData) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4">
        <p>{error || "Unable to load this playground."}</p>
        <Button asChild><Link href="/dashboard">Back to dashboard</Link></Button>
      </div>
    );
  }

  const loadedTemplate = explorer.templateData ?? templateData;

  return (
    <PlaygroundEditorWorkspace
      playgroundId={playgroundId}
      playgroundData={playgroundData}
      templateData={loadedTemplate}
      saveTemplateData={saveTemplateData}
    />
  );
}

function PlaygroundEditorWorkspace({
  playgroundId,
  playgroundData,
  templateData,
  saveTemplateData,
}: {
  playgroundId: string;
  playgroundData: { title?: string } | null;
  templateData: TemplateFolder;
  saveTemplateData: (data: TemplateFolder) => Promise<void>;
}) {
  const explorer = useFileExplorer();
  const activeFile = explorer.openFiles.find((item) => item.id === explorer.activeFileId);
  const webContainer = useWebContainer({ templateData });
  const [saveState, setSaveState] = useState<"saved" | "saving" | "unsaved">("saved");
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persistChanges = useCallback(async (nextTemplate: TemplateFolder) => {
    setSaveState("saving");
    await saveTemplateData(nextTemplate);
    explorer.markFilesSaved();
    setSaveState("saved");
  }, [explorer, saveTemplateData]);

  const scheduleAutosave = useCallback((nextTemplate: TemplateFolder) => {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    setSaveState("unsaved");
    autosaveTimer.current = setTimeout(() => {
      void persistChanges(nextTemplate);
    }, 1200);
  }, [persistChanges]);

  useEffect(() => {
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    };
  }, []);

  const handleContentChange = useCallback((content: string) => {
    if (!activeFile) return;

    explorer.updateFileContent(activeFile.id, content);
    const nextTemplate = structuredClone(templateData);
    updateFile(nextTemplate, { ...activeFile, content });
    explorer.setTemplateData(nextTemplate);
    scheduleAutosave(nextTemplate);

    const filePath = findFilePath(activeFile, templateData);
    if (filePath && webContainer.instance) {
      void webContainer.writeFileSync(filePath, content);
    }
  }, [activeFile, explorer, scheduleAutosave, templateData, webContainer]);

  const saveChanges = useCallback(async () => {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    await persistChanges(templateData);
  }, [persistChanges, templateData]);

  const applyAIChanges = useCallback(async (changes: AIFileChange[]) => {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);

    const nextTemplate = structuredClone(templateData);
    for (const change of changes) {
      if (!updateFileByPath(nextTemplate, change.path, change.content)) {
        throw new Error(`Could not find ${change.path} in this playground.`);
      }
    }

    explorer.setTemplateData(nextTemplate);
    explorer.closeAllFiles();
    const firstChangedFile = findFileByPath(nextTemplate, changes[0].path) ?? findFirstFile(nextTemplate);
    if (firstChangedFile) explorer.openFile(firstChangedFile);

    if (webContainer.instance) {
      await Promise.all(
        changes.map((change) => webContainer.writeFileSync(change.path, change.content))
      );
    }

    await persistChanges(nextTemplate);
  }, [explorer, persistChanges, templateData, webContainer]);

  return (
    <SidebarProvider>
      <div className="flex h-screen w-full flex-col overflow-hidden">
        <header className="flex h-14 items-center justify-between border-b px-4">
          <div className="flex items-center gap-3">
            <Button asChild variant="ghost" size="icon">
              <Link href="/dashboard" aria-label="Back to dashboard"><ArrowLeft /></Link>
            </Button>
            <div>
              <h1 className="font-semibold">{playgroundData?.title || "Playground"}</h1>
              <p className="text-xs text-muted-foreground">Code editor</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              {saveState === "saving" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
              {saveState === "saving" ? "Saving..." : saveState === "unsaved" ? "Unsaved changes" : "Saved"}
            </span>
            <Button onClick={saveChanges} disabled={saveState === "saved"}>
              <Save className="mr-2 h-4 w-4" />
              Save
            </Button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1">
          <TemplateFileTree
            data={templateData}
            selectedFile={activeFile}
            onFileSelect={explorer.openFile}
          />
          <main className="grid min-w-0 flex-1 grid-cols-2 bg-[#0D1117]">
            <section className="min-w-0 border-r">
              {activeFile ? (
                <PlaygroundEditor
                  activeFile={activeFile}
                  content={explorer.editorContent}
                  onContentChange={handleContentChange}
                  suggestion={null}
                  suggestionLoading={false}
                  suggestionPosition={null}
                  onAcceptSuggestion={() => undefined}
                  onRejectSuggestion={() => undefined}
                  onTriggerSuggestion={() => undefined}
                />
              ) : (
                <div className="flex h-full items-center justify-center text-muted-foreground">
                  Select a file to begin editing.
                </div>
              )}
            </section>
            <section className="min-w-0 bg-background">
              <WebContainerPreview
                templateData={templateData}
                serverUrl={webContainer.serverUrl}
                isLoading={webContainer.isLoading}
                error={webContainer.error}
                instance={webContainer.instance}
                writeFileSync={webContainer.writeFileSync}
              />
            </section>
          </main>
          <AIBuilderPanel
            projectId={playgroundId}
            files={flattenFiles(templateData)}
            onApply={applyAIChanges}
          />
        </div>
      </div>
    </SidebarProvider>
  );
}

function flattenFiles(folder: TemplateFolder, parentPath = ""): { path: string; content: string }[] {
  const files: { path: string; content: string }[] = [];
  for (const item of folder.items) {
    const itemPath = parentPath ? `${parentPath}/` : "";
    if ("filename" in item) {
      files.push({
        path: `${itemPath}${item.filename}${item.fileExtension ? `.${item.fileExtension}` : ""}`,
        content: item.content,
      });
      continue;
    }
    files.push(...flattenFiles(item, `${itemPath}${item.folderName}`));
  }
  return files;
}

function findFileByPath(folder: TemplateFolder, path: string): TemplateFile | undefined {
  const parts = path.split("/");
  const fileName = parts.pop();
  if (!fileName) return;

  let currentFolder = folder;
  for (const folderName of parts) {
    const nestedFolder = currentFolder.items.find(
      (item): item is TemplateFolder => "folderName" in item && item.folderName === folderName
    );
    if (!nestedFolder) return;
    currentFolder = nestedFolder;
  }

  return currentFolder.items.find(
    (item): item is TemplateFile =>
      "filename" in item &&
      `${item.filename}${item.fileExtension ? `.${item.fileExtension}` : ""}` === fileName
  );
}

function updateFileByPath(folder: TemplateFolder, path: string, content: string): boolean {
  const file = findFileByPath(folder, path);
  if (!file) return false;
  file.content = content;
  return true;
}

function findFirstFile(folder: TemplateFolder): TemplateFile | undefined {
  for (const item of folder.items) {
    if ("filename" in item) return item;
    const nestedFile = findFirstFile(item);
    if (nestedFile) return nestedFile;
  }
}

function updateFile(folder: TemplateFolder, updatedFile: TemplateFile): boolean {
  for (let index = 0; index < folder.items.length; index += 1) {
    const item = folder.items[index];
    if ("filename" in item) {
      if (
        item.filename === updatedFile.filename &&
        item.fileExtension === updatedFile.fileExtension
      ) {
        folder.items[index] = { ...item, content: updatedFile.content };
        return true;
      }
      continue;
    }
    if (updateFile(item, updatedFile)) return true;
  }
  return false;
}
