import type { FileSystemTree } from "@webcontainer/api";
import type { TemplateFolder } from "@/modules/playground/lib/path-to-json";
import { fileName, normalizeTemplateTree } from "@/modules/playground/lib/project-tree";

export function transformToWebContainerFormat(template: TemplateFolder): FileSystemTree {
  function folderTree(folder: TemplateFolder): FileSystemTree {
    const result: FileSystemTree = Object.create(null);
    for (const item of folder.items) {
      if ("folderName" in item) result[item.folderName] = { directory: folderTree(item) };
      else result[fileName(item)] = { file: { contents: item.content } };
    }
    return result;
  }
  return folderTree(normalizeTemplateTree(template));
}
