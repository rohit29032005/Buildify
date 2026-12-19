import type { TemplateFile, TemplateFolder } from "./path-to-json";
import { fileName, findFileByPath, flattenFiles } from "./project-tree";

export function findFilePath(file: TemplateFile & { path?: string }, folder: TemplateFolder): string | null {
  if (file.path && findFileByPath(folder, file.path)) return file.path;
  const entries = flattenFiles(folder);
  const byIdentity = entries.find((entry) => entry.file === file);
  if (byIdentity) return byIdentity.path;
  const matches = entries.filter((entry) => fileName(entry.file) === fileName(file));
  return matches.length === 1 ? matches[0].path : null;
}

export function generateFileId(file: TemplateFile & { path?: string }, rootFolder: TemplateFolder): string {
  const path = findFilePath(file, rootFolder);
  if (!path) throw new Error("The file location is ambiguous. Select it again from the explorer.");
  return path;
}
