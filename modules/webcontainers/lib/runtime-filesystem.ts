import type { WebContainer } from "@webcontainer/api";
import type { TemplateFolder } from "@/modules/playground/lib/path-to-json";
import { flattenFiles, isSafeRelativePath, normalizeTemplateTree } from "@/modules/playground/lib/project-tree";
import { withDeadline } from "@/lib/deadline";
import { transformToWebContainerFormat } from "../hooks/transformer";

function completion() {
  let resolve!: () => void, reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
type Task = ReturnType<typeof completion> & ({ kind: "writes"; files: Map<string, string> } | { kind: "mount" | "sync"; tree: TemplateFolder });

export function createRuntimeFilesystem(runtime: Pick<WebContainer, "fs" | "mount">, onFailure: () => void = () => {}, timeoutMs = 20_000) {
  const queue: Task[] = [];
  let running = false, disposed = false;
  let files = new Map<string, string>(), folders = new Set<string>();
  const closed = () => new Error("This preview is no longer available. Restart the preview.");
  const check = () => { if (disposed) throw closed(); };

  async function write(path: string, content: string) {
    check();
    const folder = path.split("/").slice(0, -1).join("/");
    if (folder && !folders.has(folder)) {
      await runtime.fs.mkdir(folder, { recursive: true }); check();
      const parts = folder.split("/");
      for (let i = 1; i <= parts.length; i++) folders.add(parts.slice(0, i).join("/"));
    }
    await runtime.fs.writeFile(path, content); check(); files.set(path, content);
  }

  async function apply(task: Task) {
    if (task.kind === "writes") {
      for (const [path, content] of task.files) if (files.get(path) !== content) await write(path, content);
      return;
    }
    const tree = normalizeTemplateTree(task.tree);
    const desiredFiles = new Map(flattenFiles(tree).map(({ path, content }) => [path, content]));
    const desiredFolders = new Set<string>();
    function collect(folder: TemplateFolder, parent = "") {
      for (const item of folder.items) if ("folderName" in item) {
        const path = parent ? parent + "/" + item.folderName : item.folderName;
        desiredFolders.add(path); collect(item, path);
      }
    }
    collect(tree);
    if (task.kind === "mount") {
      check(); await runtime.mount(transformToWebContainerFormat(tree)); check();
    } else {
      for (const path of files.keys()) if (!desiredFiles.has(path)) { check(); await runtime.fs.rm(path, { force: true }); }
      for (const path of [...folders].sort((a, b) => b.length - a.length)) if (!desiredFolders.has(path)) { check(); await runtime.fs.rm(path, { recursive: true, force: true }); folders.delete(path); }
      for (const path of desiredFolders) if (!folders.has(path)) { check(); await runtime.fs.mkdir(path, { recursive: true }); folders.add(path); }
      for (const [path, content] of desiredFiles) if (files.get(path) !== content) await write(path, content);
    }
    check(); files = desiredFiles; folders = desiredFolders;
  }

  async function drain() {
    if (running || disposed) return;
    running = true;
    try {
      while (queue.length && !disposed) {
        const task = queue.shift()!;
        try { await withDeadline(apply(task), timeoutMs); task.resolve(); }
        catch {
          const wasOpen = !disposed; disposed = true; task.reject(closed());
          for (const pending of queue.splice(0)) pending.reject(closed());
          if (wasOpen) onFailure();
        }
      }
    } finally { running = false; }
  }
  function schedule(task: Task) { queue.push(task); void Promise.resolve().then(drain); return task.promise; }
  return {
    write(path: string, content: string) {
      if (disposed || !isSafeRelativePath(path)) return Promise.reject(closed());
      // Coalesce only queued work. In-flight waiters settle after their own
      // batch, so continuous typing cannot retain a single promise forever.
      const tail = queue.at(-1);
      if (tail?.kind === "writes") { tail.files.set(path, content); return tail.promise; }
      return schedule({ kind: "writes", files: new Map([[path, content]]), ...completion() });
    },
    mount(tree: TemplateFolder) {
      if (disposed) return Promise.reject(closed());
      return schedule({ kind: "mount", tree, ...completion() });
    },
    sync(tree: TemplateFolder) {
      if (disposed) return Promise.reject(closed());
      const tail = queue.at(-1);
      if (tail?.kind === "sync") { tail.tree = tree; return tail.promise; }
      return schedule({ kind: "sync", tree, ...completion() });
    },
    dispose() { disposed = true; for (const task of queue.splice(0)) task.reject(closed()); },
  };
}
