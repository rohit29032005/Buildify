// Synthetic operation/latency check; this is not a production load benchmark.
const { performance } = require("node:perf_hooks");
const assert = require("node:assert/strict");
const { createLoader } = require("../tests/security/helpers.cjs");
const { updateFileAtPath, findFileByPath } = createLoader()("modules/playground/lib/project-tree.ts");
const input = { folderName: "Root", items: Array.from({ length: 100 }, (_, folder) => ({ folderName: "folder" + folder, items: Array.from({ length: 30 }, (_, file) => ({ filename: "file" + file, fileExtension: "js", content: "x".repeat(100) })) })) };
const selected = "folder99/file29.js";
function previousStrategy(tree, content) { const copy = structuredClone(tree); findFileByPath(copy, selected).content = content; return copy; }
function measure(update) {
  const samples = [];
  for (let trial = 0; trial < 5; trial++) {
    let current = input; const start = performance.now();
    for (let edit = 0; edit < 200; edit++) current = update(current, "edit " + edit);
    samples.push(performance.now() - start); assert.equal(findFileByPath(current, selected).content, "edit 199");
  }
  return Number(samples.sort((a, b) => a - b)[2].toFixed(2));
}
const before = measure(previousStrategy), after = measure((tree, content) => updateFileAtPath(tree, selected, content));
const changed = updateFileAtPath(input, selected, "new");
assert.equal(changed.items[0], input.items[0]); assert.equal(input.items[99].items[29].content, "x".repeat(100));
const result = {
  kind: "synthetic-local-fixture", files: 3000, editsPerTrial: 200, trials: 5,
  legacyCloneMedianMs: before, pathCopyMedianMs: after,
  legacyCopiedNodesPerEdit: 3101, pathCopyReplacedNodesPerEdit: 3,
  note: "Identical final content and unchanged old snapshots verified. Timing is local and does not establish user capacity or production latency.",
};
console.log(JSON.stringify(result, null, 2));
