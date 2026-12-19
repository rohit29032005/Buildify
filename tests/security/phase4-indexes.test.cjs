const assert = require("node:assert/strict");
const test = require("node:test");
const { execFileSync } = require("node:child_process");
const { indexes, applyIndexPlan } = require("../../scripts/lib/phase4-indexes.cjs");

function fixture(initial = []) {
  const collections = new Map(initial), commands = [];
  const client = { async $runCommandRaw(command) {
    commands.push(structuredClone(command));
    if (command.listCollections) return { cursor: { firstBatch: collections.has(command.filter.name) ? [{ name: command.filter.name }] : [] } };
    if (command.listIndexes) return { cursor: { firstBatch: structuredClone(collections.get(command.listIndexes)) } };
    if (command.createIndexes) { const rows = collections.get(command.createIndexes) ?? []; rows.push(...structuredClone(command.indexes)); collections.set(command.createIndexes, rows); return { ok: 1 }; }
    if (command.collMod) { collections.get(command.collMod).find((row) => row.name === command.index.name).expireAfterSeconds = command.index.expireAfterSeconds; return { ok: 1 }; }
    throw new Error("Unexpected index operation");
  } };
  return { client, collections, commands };
}

test("default index command is an offline plan even with an invalid database URL", () => {
  const result = JSON.parse(execFileSync(process.execPath, ["scripts/phase4-indexes.cjs"], { cwd: require("node:path").resolve(__dirname, "../.."), env: { ...process.env, PHASE4_DATABASE_URL: "invalid" }, windowsHide: true, encoding: "utf8" }));
  assert.equal(result.mode, "plan"); assert.equal(result.indexes.length, 6);
  const ttl = indexes.filter(({ index }) => index.expireAfterSeconds === 0);
  assert.deepEqual(ttl.map(({ collection }) => collection), ["UsageBucket", "ResourceLease", "AiGeneration"]);
  assert.deepEqual(indexes[0].index.key, { userId: 1, createdAt: -1, _id: -1 });
});

test("the index plan creates missing collections and is idempotent", async () => {
  const f = fixture(); await applyIndexPlan(f.client);
  assert.equal(f.commands.filter((command) => command.createIndexes).length, 6);
  await applyIndexPlan(f.client);
  assert.equal(f.commands.filter((command) => command.createIndexes).length, 6);
  assert.equal(f.commands.some((command) => command.drop || command.dropIndexes), false);
});

test("a matching ordinary expiry index is converted without dropping it", async () => {
  const f = fixture([["UsageBucket", [{ name: "UsageBucket_expiry", key: { expiresAt: 1 } }]]]);
  await applyIndexPlan(f.client);
  assert.ok(f.commands.some((command) => command.collMod === "UsageBucket" && command.index.expireAfterSeconds === 0));
});

test("conflicting or equivalent differently named indexes require review instead of destructive replacement", async () => {
  for (const index of [{ name: "Playground_owner_created_id", key: { userId: 1 }, unique: true }, { name: "different", key: { userId: 1, createdAt: -1, _id: -1 } }]) {
    const f = fixture([["Playground", [index]]]); await assert.rejects(() => applyIndexPlan(f.client), /Review/i);
    assert.equal(f.commands.some((command) => command.createIndexes || command.collMod || command.dropIndexes), false);
  }
});
