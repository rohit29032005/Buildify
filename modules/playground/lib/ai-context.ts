import { flattenFiles } from "./project-tree";
import type { TemplateFolder } from "./path-to-json";

// Keep complete files: truncating a file that AI replaces could destroy its
// omitted contents. Large/generated/credential files are left untouched.
export function selectAiContext(tree: TemplateFolder, activePath?: string | null) {
  const preferred = /(^|\/)(App\.(jsx?|tsx?)|page\.tsx?|index\.html|style\.css|styles\.css|package\.json)$/;
  const eligible = flattenFiles(tree).filter(({ path, content }) => content.length <= 80_000 &&
    !/(^|\/)(node_modules|\.git|dist|build)(\/|$)/.test(path) &&
    !/(^|\/)(\.env(?:\..*)?|\.npmrc|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(path) && !/\.(pem|key)$/i.test(path));
  eligible.sort((a, b) => Number(b.path === activePath) - Number(a.path === activePath) || Number(preferred.test(b.path)) - Number(preferred.test(a.path)) || a.path.localeCompare(b.path));
  const result: { path: string; content: string }[] = [];
  let total = 0;
  let encodedBytes = 0;
  for (const { path, content } of eligible) {
    if (result.length === 60) break;
    if (total + content.length > 180_000) continue;
    const bytes = new TextEncoder().encode(JSON.stringify({ path, content })).byteLength;
    if (encodedBytes + bytes > 500_000) continue;
    result.push({ path, content }); total += content.length; encodedBytes += bytes;
  }
  return result;
}
