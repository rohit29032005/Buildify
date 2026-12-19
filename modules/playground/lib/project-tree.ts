import type { TemplateFile, TemplateFolder } from "./path-to-json";

export const PROJECT_LIMITS = {
  maxNodes: 4000, maxDepth: 32, maxPathLength: 512, maxProjectBytes: 950_000,
} as const;

export class ProjectValidationError extends Error {
  constructor(message = "Invalid project files.") { super(message); this.name = "ProjectValidationError"; }
}

export const fileName = (file: TemplateFile) => file.filename + (file.fileExtension ? "." + file.fileExtension : "");

export function isSafeSegment(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 255 &&
    value !== "." && value !== ".." && value !== "__proto__" &&
    Array.from(value).every((character) => {
      const code = character.charCodeAt(0);
      return character !== "/" && code !== 92 && code >= 32 && code !== 127;
    });
}

export function isSafeRelativePath(value: unknown): value is string {
  return typeof value === "string" && value.length <= PROJECT_LIMITS.maxPathLength &&
    value.split("/").every(isSafeSegment);
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function onlyKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every((key) => keys.includes(key));
}

// Iterative validation bounds depth before recursive consumers or serialization run.
export function normalizeTemplateTree(value: unknown): TemplateFolder {
  const source = Array.isArray(value) ? { folderName: "Root", items: value } : value;
  if (!record(source) || !isSafeSegment(source.folderName) || !Array.isArray(source.items)) throw new ProjectValidationError();
  const root: TemplateFolder = { folderName: source.folderName, items: [] };
  const seen = new WeakSet<object>();
  const stack = [{ source, target: root, path: "", depth: 0 }];
  let nodes = 0;
  while (stack.length) {
    const entry = stack.pop()!;
    if (seen.has(entry.source) || !onlyKeys(entry.source, ["folderName", "items"]) ||
        entry.depth > PROJECT_LIMITS.maxDepth || !Array.isArray(entry.source.items)) throw new ProjectValidationError();
    seen.add(entry.source);
    const names = new Set<string>();
    for (const item of entry.source.items) {
      if (++nodes > PROJECT_LIMITS.maxNodes || !record(item) || seen.has(item)) throw new ProjectValidationError();
      const isFolder = "folderName" in item;
      let name: string;
      let result: TemplateFile | TemplateFolder;
      if (isFolder) {
        if (!isSafeSegment(item.folderName) || !Array.isArray(item.items)) throw new ProjectValidationError();
        name = item.folderName;
        result = { folderName: name, items: [] };
      } else {
        if (!onlyKeys(item, ["filename", "fileExtension", "content"]) || !isSafeSegment(item.filename) ||
            typeof item.fileExtension !== "string" || (item.fileExtension !== "" && !isSafeSegment(item.fileExtension)) ||
            typeof item.content !== "string") throw new ProjectValidationError();
        result = { filename: item.filename, fileExtension: item.fileExtension, content: item.content };
        name = fileName(result);
        if (!isSafeSegment(name)) throw new ProjectValidationError();
        seen.add(item);
      }
      const itemPath = entry.path ? entry.path + "/" + name : name;
      if (names.has(name) || itemPath.length > PROJECT_LIMITS.maxPathLength) throw new ProjectValidationError("Duplicate or invalid file paths.");
      names.add(name);
      entry.target.items.push(result);
      if (isFolder) stack.push({ source: item, target: result as TemplateFolder, path: itemPath, depth: entry.depth + 1 });
    }
  }
  if (new TextEncoder().encode(JSON.stringify(root)).byteLength > PROJECT_LIMITS.maxProjectBytes) {
    throw new ProjectValidationError("This project exceeds the supported save size. Download a copy and reduce its size.");
  }
  return root;
}

export function parseSavedTemplate(content: unknown): TemplateFolder {
  try { return normalizeTemplateTree(typeof content === "string" ? JSON.parse(content) : content); }
  catch (error) { if (error instanceof ProjectValidationError) throw error; throw new ProjectValidationError("Saved project files could not be read."); }
}

export function findFileByPath(folder: TemplateFolder, path: string): TemplateFile | undefined {
  if (!isSafeRelativePath(path)) return undefined;
  const parts = path.split("/");
  const name = parts.pop()!;
  let current = folder;
  for (const part of parts) {
    const next = current.items.find((item): item is TemplateFolder => "folderName" in item && item.folderName === part);
    if (!next) return undefined;
    current = next;
  }
  return current.items.find((item): item is TemplateFile => "filename" in item && fileName(item) === name);
}

export function flattenFiles(folder: TemplateFolder, parentPath = ""): { path: string; file: TemplateFile; content: string }[] {
  return folder.items.flatMap((item) => {
    const prefix = parentPath ? parentPath + "/" : "";
    return "filename" in item ? [{ path: prefix + fileName(item), file: item, content: item.content }] :
      flattenFiles(item, prefix + item.folderName);
  });
}

export function updateFileAtPath(folder: TemplateFolder, path: string, content: string): TemplateFolder {
  if (!isSafeRelativePath(path)) throw new Error("The selected file no longer exists.");
  const parts = path.split("/");
  function replace(current: TemplateFolder, depth: number): TemplateFolder {
    const last = depth === parts.length - 1;
    const index = current.items.findIndex((item) => last ? "filename" in item && fileName(item) === parts[depth] : "folderName" in item && item.folderName === parts[depth]);
    if (index < 0) throw new Error("The selected file no longer exists.");
    const item = current.items[index];
    const next = "filename" in item ? (item.content === content ? item : { ...item, content }) : replace(item, depth + 1);
    if (next === item) return current;
    const items = current.items.slice(); items[index] = next;
    return { ...current, items };
  }
  return replace(folder, 0);
}
