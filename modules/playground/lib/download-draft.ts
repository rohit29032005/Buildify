import type { TemplateFolder } from "./path-to-json";

export function downloadDraft(tree: TemplateFolder) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(tree)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = "project-draft.json"; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
