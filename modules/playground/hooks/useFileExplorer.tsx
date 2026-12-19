import { create } from "zustand";
import { toast } from "sonner";
import type { TemplateFile, TemplateFolder } from "../lib/path-to-json";
import { findFilePath } from "../lib";
import { fileName, findFileByPath, normalizeTemplateTree, isSafeSegment, updateFileAtPath } from "../lib/project-tree";

export interface OpenFile extends TemplateFile {
  id: string;
  path: string;
  hasUnsavedChanges: boolean;
  originalContent: string;
}
type SaveTree = (data: TemplateFolder) => Promise<void>;
type WriteFile = (path: string, content: string) => Promise<void>;
type Container = { fs: { mkdir: (path: string, options: { recursive: true }) => Promise<unknown> } } | null;

interface FileExplorerState {
  ownerId: string; playgroundId: string;
  templateData: TemplateFolder | null; explorerTree: TemplateFolder | null; openFiles: OpenFile[];
  activeFileId: string | null; editorContent: string;
  setScope: (ownerId: string, playgroundId: string) => void;
  resetScope: (ownerId: string, playgroundId: string) => void;
  setPlaygroundId: (id: string) => void;
  setTemplateData: (data: TemplateFolder | null) => void;
  setEditorContent: (content: string) => void;
  setOpenFiles: (files: OpenFile[]) => void;
  setActiveFileId: (id: string | null) => void;
  openFile: (file: TemplateFile, path?: string) => void;
  closeFile: (id: string) => void;
  closeAllFiles: () => void;
  updateFileContent: (id: string, content: string) => void;
  markFilesSaved: (snapshot: TemplateFolder) => void;
  handleAddFile: (file: TemplateFile, parent: string, write: WriteFile, instance: Container, save: SaveTree) => Promise<void>;
  handleAddFolder: (folder: TemplateFolder, parent: string, instance: Container, save: SaveTree) => Promise<void>;
  handleDeleteFile: (file: TemplateFile, parent: string, save: SaveTree) => Promise<void>;
  handleDeleteFolder: (folder: TemplateFolder, parent: string, save: SaveTree) => Promise<void>;
  handleRenameFile: (file: TemplateFile, name: string, extension: string, parent: string, save: SaveTree) => Promise<void>;
  handleRenameFolder: (folder: TemplateFolder, name: string, parent: string, save: SaveTree) => Promise<void>;
}

const empty = () => ({ ownerId: "", playgroundId: "", templateData: null, explorerTree: null, openFiles: [] as OpenFile[], activeFileId: null, editorContent: "" });
const join = (parent: string, name: string) => parent ? parent + "/" + name : name;
function folderAt(tree: TemplateFolder, path: string): TemplateFolder {
  let current = tree;
  for (const name of path.split("/").filter(Boolean)) {
    const next = current.items.find((item): item is TemplateFolder => "folderName" in item && item.folderName === name);
    if (!next) throw new Error("Folder not found.");
    current = next;
  }
  return current;
}

export const useFileExplorer = create<FileExplorerState>((set, get) => {
  const sameScope = (owner: string, project: string) => get().ownerId === owner && get().playgroundId === project;
  async function changeTree(change: (tree: TemplateFolder) => void, save: SaveTree, remap: (path: string) => string = (path) => path) {
    const state = get();
    if (!state.templateData) throw new Error("Project not loaded.");
    const next = structuredClone(state.templateData);
    change(next);
    const tree = normalizeTemplateTree(next);
    const openFiles = state.openFiles.flatMap((file) => {
      const path = remap(file.id);
      const current = findFileByPath(tree, path);
      return current ? [{ ...file, ...current, id: path, path, hasUnsavedChanges: current.content !== file.originalContent }] : [];
    });
    const activeFileId = state.activeFileId ? remap(state.activeFileId) : null;
    const active = openFiles.find((file) => file.id === activeFileId) ?? openFiles[0];
    set({ templateData: tree, explorerTree: tree, openFiles, activeFileId: active?.id ?? null, editorContent: active?.content ?? "" });
    await save(tree);
    return sameScope(state.ownerId, state.playgroundId);
  }

  return {
    ...empty(),
    setScope(ownerId, playgroundId) {
      if (!sameScope(ownerId, playgroundId)) set({ ...empty(), ownerId, playgroundId });
    },
    resetScope(ownerId, playgroundId) { if (sameScope(ownerId, playgroundId)) set(empty()); },
    setPlaygroundId(playgroundId) { get().setScope(get().ownerId, playgroundId); },
    setTemplateData(data) { const tree = data ? normalizeTemplateTree(data) : null; set({ templateData: tree, explorerTree: tree }); },
    setEditorContent: (editorContent) => set({ editorContent }),
    setOpenFiles: (openFiles) => set({ openFiles }),
    setActiveFileId(id) {
      const file = get().openFiles.find((entry) => entry.id === id);
      set({ activeFileId: file?.id ?? null, editorContent: file?.content ?? "" });
    },
    openFile(file, explicitPath) {
      const state = get();
      if (!state.templateData) return;
      const path = explicitPath ?? findFilePath(file, state.templateData);
      const stored = path ? findFileByPath(state.templateData, path) : null;
      if (!path || !stored) throw new Error("Select this file again from the explorer.");
      const existing = state.openFiles.find((entry) => entry.id === path);
      const opened: OpenFile = existing ?? { ...stored, id: path, path, originalContent: stored.content, hasUnsavedChanges: false };
      set({ openFiles: existing ? state.openFiles : [...state.openFiles, opened], activeFileId: path, editorContent: opened.content });
    },
    closeFile(id) {
      const state = get();
      const openFiles = state.openFiles.filter((file) => file.id !== id);
      const active = openFiles.find((file) => file.id === state.activeFileId) ?? openFiles.at(-1);
      set({ openFiles, activeFileId: active?.id ?? null, editorContent: active?.content ?? "" });
    },
    closeAllFiles: () => set({ openFiles: [], activeFileId: null, editorContent: "" }),
    updateFileContent(id, content) {
      const state = get();
      if (!state.templateData) return;
      const templateData = updateFileAtPath(state.templateData, id, content);
      if (templateData === state.templateData) return;
      set({
        templateData,
        openFiles: state.openFiles.map((file) => file.id === id ? { ...file, content, hasUnsavedChanges: content !== file.originalContent } : file),
        editorContent: state.activeFileId === id ? content : state.editorContent,
      });
    },
    markFilesSaved(snapshot) {
      set((state) => ({ openFiles: state.openFiles.map((file) => {
        const saved = findFileByPath(snapshot, file.id);
        return saved ? { ...file, originalContent: saved.content, hasUnsavedChanges: file.content !== saved.content } : file;
      }) }));
    },
    async handleAddFile(file, parent, write, _instance, save) {
      const scope = get();
      const path = join(parent, fileName(file));
      const current = await changeTree((tree) => folderAt(tree, parent).items.push({ filename: file.filename, fileExtension: file.fileExtension, content: file.content }), save);
      if (!current) return;
      await write(path, file.content);
      if (sameScope(scope.ownerId, scope.playgroundId)) get().openFile(file, path);
    },
    async handleAddFolder(folder, parent, instance, save) {
      const current = await changeTree((tree) => folderAt(tree, parent).items.push(folder), save);
      if (current && instance) await instance.fs.mkdir(join(parent, folder.folderName), { recursive: true });
    },
    async handleDeleteFile(file, parent, save) {
      const current = await changeTree((tree) => {
        const folder = folderAt(tree, parent);
        folder.items = folder.items.filter((item) => !("filename" in item) || fileName(item) !== fileName(file));
      }, save);
      if (current) toast.success("File deleted.");
    },
    async handleDeleteFolder(folder, parent, save) {
      const current = await changeTree((tree) => {
        const target = folderAt(tree, parent);
        target.items = target.items.filter((item) => !("folderName" in item) || item.folderName !== folder.folderName);
      }, save);
      if (current) toast.success("Folder deleted.");
    },
    async handleRenameFile(file, name, extension, parent, save) {
      if (!isSafeSegment(name) || (extension !== "" && !isSafeSegment(extension))) throw new Error("Invalid file name.");
      const oldPath = join(parent, fileName(file));
      const nextPath = join(parent, fileName({ ...file, filename: name, fileExtension: extension }));
      await changeTree((tree) => {
        const target = findFileByPath(tree, oldPath);
        if (!target) throw new Error("File not found.");
        target.filename = name; target.fileExtension = extension;
      }, save, (path) => path === oldPath ? nextPath : path);
    },
    async handleRenameFolder(folder, name, parent, save) {
      if (!isSafeSegment(name)) throw new Error("Invalid folder name.");
      const oldPath = join(parent, folder.folderName);
      const nextPath = join(parent, name);
      await changeTree((tree) => { folderAt(tree, oldPath).folderName = name; }, save,
        (path) => path.startsWith(oldPath + "/") ? nextPath + path.slice(oldPath.length) : path);
    },
  };
});
