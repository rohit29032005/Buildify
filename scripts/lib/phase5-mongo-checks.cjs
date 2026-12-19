const assert = require("node:assert/strict");
const { createLoader } = require("../../tests/security/helpers.cjs");

module.exports = async function phase5Checks(db) {
  let checks = 0;
  const loader = (id = "alice", database = db, version = 0) => createLoader({ "@/lib/db": { db: database }, "@/modules/auth/actions": { currentUser: async () => ({ id, sessionVersion: version }) }, "next/cache": { revalidatePath() {} } });
  await db.playground.create({ data: { id: "privacy-project", userId: "alice", title: "Privacy fixture", templateFiles: { create: { content: "synthetic source", revision: null } } } });
  await db.account.create({ data: { userId: "alice", type: "oauth", provider: "github", providerAccountId: "alice-test-identity", accessToken: "SYNTHETIC-PRIVATE-CREDENTIAL" } });
  await db.chatMessage.create({ data: { userId: "alice", role: "user", content: "synthetic message" } });
  await db.starMark.create({ data: { userId: "alice", playgroundId: "privacy-project", isMarked: true } });
  const output = await new Response(loader()("lib/account-export.ts").accountExport({ id: "alice", sessionVersion: 0 }, new AbortController().signal)).text();
  assert.match(output, /"type":"complete"/); assert.match(output, /synthetic source/);
  assert.doesNotMatch(output, /SYNTHETIC-PRIVATE-CREDENTIAL|accessToken|refreshToken|bob/); checks++;
  const bob = { projects: await db.playground.count({ where: { userId: "bob" } }), users: await db.user.count({ where: { id: "bob" } }) };
  const work = loader(), deleting = work("modules/auth/actions/privacy.ts"), writes = work("modules/playground/actions/index.ts");
  const results = await Promise.all([deleting.deleteMyAccount("DELETE"), writes.SaveUpdatedCode("privacy-project", { folderName: "Root", items: [{ filename: "race", fileExtension: "js", content: "last edit" }] }, null)]);
  assert.equal(results[0].success, true); checks++;
  assert.equal(await db.user.count({ where: { id: "alice" } }), 0);
  assert.equal(await db.account.count({ where: { userId: "alice" } }), 0);
  assert.equal(await db.playground.count({ where: { userId: "alice" } }), 0);
  assert.equal(await db.templateFile.count({ where: { playgroundId: "privacy-project" } }), 0);
  assert.equal(await db.starMark.count({ where: { userId: "alice" } }), 0);
  assert.equal(await db.chatMessage.count({ where: { userId: "alice" } }), 0);
  assert.equal(await db.aiGeneration.count({ where: { userId: "alice" } }), 0); checks++;
  assert.equal(await db.playground.count({ where: { userId: "bob" } }), bob.projects);
  assert.equal(await db.user.count({ where: { id: "bob" } }), bob.users); checks++;
  assert.equal((await writes.SaveUpdatedCode("privacy-project", { folderName: "Root", items: [] }, null)).success, false);
  await assert.rejects(() => work("modules/dashboard/actions/index.ts").createPlayground({ title: "stale", template: "REACT" }));
  await assert.rejects(() => work("lib/ai-budget.ts").admitAiGeneration("alice", "privacy-project", "synthetic-model", "stale", [{ path: "a.js", content: "synthetic" }]));
  assert.equal(await db.templateFile.count({ where: { playgroundId: "privacy-project" } }), 0); checks++;
  // Inject failure after MongoDB has executed its actual cascade. The enclosing
  // transaction must restore the parent and every removed child.
  const interrupted = new Proxy(db, { get(target, property) {
    if (property !== "$transaction") return target[property];
    return (work, options) => target.$transaction((tx) => work(new Proxy(tx, { get(transaction, key) {
      if (key !== "user") return transaction[key];
      return new Proxy(transaction.user, { get(model, method) { return method === "delete" ? async (args) => { await model.delete(args); throw Error("Synthetic cascade interruption"); } : model[method]; } });
    } })), options);
  } });
  const charlieProjects = await db.playground.count({ where: { userId: "charlie" } });
  assert.equal((await loader("charlie", interrupted)("modules/auth/actions/privacy.ts").deleteMyAccount("DELETE")).success, false);
  assert.equal((await db.user.findUnique({ where: { id: "charlie" } })).disabled, false);
  assert.equal(await db.playground.count({ where: { userId: "charlie" } }), charlieProjects);
  assert.equal(await db.templateFile.count({ where: { playgroundId: "project-charlie" } }), 1); checks++;
  await db.user.update({ where: { id: "charlie" }, data: { sessionVersion: 1 } });
  assert.equal((await loader("charlie")("modules/auth/actions/privacy.ts").deleteMyAccount("DELETE")).success, false);
  assert.equal(await db.user.count({ where: { id: "charlie" } }), 1); checks++;
  await db.$runCommandRaw({ update: "User", updates: [{ q: { _id: "charlie" }, u: { $unset: { disabled: "", sessionVersion: "" } } }] });
  assert.equal((await loader("charlie")("modules/auth/actions/privacy.ts").deleteMyAccount("DELETE")).success, true);
  assert.equal(await db.playground.count({ where: { userId: "charlie" } }), 0); checks++;
  return checks;
};
