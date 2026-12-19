const assert = require("node:assert/strict");
const test = require("node:test");
const { createLoader, plain, deferred } = require("./helpers.cjs");
const { attachUsageDatabase, matches } = require("./usage-fixture.cjs");

function fixture() {
  const users = new Map(["alice", "bob"].map((id) => [id, { id, name: id, email: id + "@synthetic.invalid", image: null, disabled: false, sessionVersion: 0, accessToken: "private-profile-field", createdAt: new Date(0), updatedAt: new Date(0) }]));
  const projects = new Map(["alice", "bob"].map((id) => ["project-" + id, { id: "project-" + id, userId: id, title: id, template: "REACT", description: null, createdAt: new Date(0), updatedAt: new Date(0), templateFiles: [{ content: id + " code", revision: null }], Starmark: [{ userId: id, isMarked: true }] }]));
  const identities = new Map(["alice", "bob"].map((id) => [id, { id, userId: id, provider: "google", providerAccountId: "provider-" + id, type: "oidc", accessToken: "SYNTHETIC-PRIVATE-TOKEN", refreshToken: "SYNTHETIC-PRIVATE-REFRESH" }]));
  const messages = new Map(["alice", "bob"].map((id) => [id, { id, userId: id, role: "user", content: id + " message", createdAt: new Date(0) }]));
  const calls = []; let session = { id: "alice", sessionVersion: 0 };
  const select = (row, fields) => row ? Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value === true ? structuredClone(row[key]) : (row[key] ?? []).filter((item) => !value.where || matches(item, value.where)).map((item) => select(item, value.select))])) : null;
  const find = (records, name) => ({
    async findMany(args) { calls.push([name, plain(args)]); return [...records.values()].filter((row) => matches(row, args.where)).sort((a, b) => a.id < b.id ? -1 : 1).slice(0, args.take).map((row) => select(row, args.select)); },
  });
  const db = {
    user: {
      async findUnique(args) { calls.push(["user", plain(args)]); return select([...users.values()].find((row) => matches(row, args.where)), args.select); },
      async update({ where, data }) { const row = [...users.values()].find((item) => matches(item, where)); if (!row) throw Object.assign(Error("private owner failure"), { code: "P2025" }); Object.assign(row, structuredClone(data)); return { id: row.id }; },
      async delete({ where }) { const owned = [...projects.values()].filter((p) => p.userId === where.id).map((p) => p.id); for (const id of owned) projects.delete(id); for (const records of [identities, messages]) for (const [id, row] of records) if (row.userId === where.id) records.delete(id); users.delete(where.id); return { id: where.id }; },
    },
    playground: { ...find(projects, "project") }, account: find(identities, "account"), chatMessage: find(messages, "message"),
  };
  const usage = attachUsageDatabase(db, projects, [users, identities, messages]);
  const load = createLoader({ "@/lib/db": { db }, "@/modules/auth/actions": { currentUser: async () => session }, "@/modules/auth/actions/index": { currentUser: async () => session } });
  return { ...usage, users, projects, identities, messages, calls, load, actions: load("modules/auth/actions/privacy.ts"), as: (value) => { session = value; } };
}

test("anonymous deletion and client-supplied owner objects cannot erase accounts", async () => {
  const f = fixture(); f.as(null);
  assert.equal((await f.actions.deleteMyAccount("DELETE")).success, false);
  f.as({ id: "alice", sessionVersion: 0 });
  for (const input of [null, "delete", " DELETE", { confirmation: "DELETE", userId: "bob" }]) assert.equal((await f.actions.deleteMyAccount(input)).success, false);
  assert.equal(f.users.size, 2); assert.equal(f.calls.length, 0);
});

test("deletion removes only the authenticated owner's data and revokes its stored identity", async () => {
  const f = fixture();
  await f.db.aiGeneration.create({ data: { id: "alice-ai", userId: "alice" } });
  await f.db.aiGeneration.create({ data: { id: "bob-ai", userId: "bob" } });
  assert.equal((await f.actions.deleteMyAccount("DELETE")).success, true);
  assert.deepEqual([...f.users.keys()], ["bob"]); assert.deepEqual([...f.projects.keys()], ["project-bob"]);
  assert.deepEqual([...f.identities.keys()], ["bob"]); assert.deepEqual([...f.messages.keys()], ["bob"]);
  assert.deepEqual([...f.generations.keys()], ["bob-ai"]);
});

test("cascade failure rolls back disablement and every earlier deletion without leaking details", async () => {
  const f = fixture(); await f.db.aiGeneration.create({ data: { id: "alice-ai", userId: "alice" } });
  f.db.user.delete = async () => { f.projects.delete("project-alice"); throw Error("SYNTHETIC-PRIVATE-DATABASE-DETAIL"); };
  const result = await f.actions.deleteMyAccount("DELETE");
  assert.equal(result.success, false); assert.doesNotMatch(result.message, /PRIVATE/);
  assert.equal(f.users.get("alice").disabled, false); assert.equal(f.users.get("alice").sessionVersion, 0);
  assert.equal(f.projects.has("project-alice"), true); assert.equal(f.generations.has("alice-ai"), true);
});

for (const changed of [{ disabled: true }, { sessionVersion: 1 }]) test("deletion rechecks the stored owner after authentication: " + JSON.stringify(changed), async () => {
  const f = fixture(); Object.assign(f.users.get("alice"), changed);
  assert.equal((await f.actions.deleteMyAccount("DELETE")).success, false); assert.equal(f.projects.size, 2);
});

test("legacy accounts without revocation fields can delete without a backfill", async () => {
  const f = fixture(); delete f.users.get("alice").sessionVersion; delete f.users.get("alice").disabled;
  assert.equal((await f.actions.deleteMyAccount("DELETE")).success, true);
});

test("a write admitted before deletion commits first and is included in the deletion", async () => {
  const f = fixture(), gate = deferred(), entered = deferred();
  const { ownerWrite } = f.load("lib/active-owner.ts");
  const writing = ownerWrite("alice", async () => { entered.resolve(); await gate.promise; f.projects.get("project-alice").title = "last edit"; });
  await entered.promise; const deleting = f.actions.deleteMyAccount("DELETE"); gate.resolve();
  await writing; assert.equal((await deleting).success, true); assert.equal(f.projects.has("project-alice"), false);
});

test("a stale authorized write after account deletion cannot recreate child data", async () => {
  const f = fixture(); await f.actions.deleteMyAccount("DELETE"); let ran = false;
  await assert.rejects(() => f.load("lib/active-owner.ts").ownerWrite("alice", async () => { ran = true; }));
  assert.equal(ran, false); assert.equal(f.projects.has("project-alice"), false);
});

test("account export is owner scoped, bounded and excludes provider credentials and private fields", async () => {
  const f = fixture(); const response = new Response(f.load("lib/account-export.ts").accountExport({ id: "alice", sessionVersion: 0 }, new AbortController().signal));
  const text = await response.text(); const records = text.trim().split("\n").map(JSON.parse);
  assert.equal(records.at(-1).type, "complete"); assert.equal(records.filter((row) => row.type === "project").length, 1);
  assert.match(text, /alice code/); assert.doesNotMatch(text, /bob|PRIVATE|accessToken|refreshToken|sessionVersion|projectWriteToken/);
  for (const [name, args] of f.calls.filter(([name]) => name !== "user")) { assert.equal(args.where.userId, "alice"); assert.ok(args.take <= 50); if (name === "project") assert.equal(args.take, 1); }
});

test("an export interrupted by revocation has an error marker instead of claiming completion", async () => {
  const f = fixture(); const reader = f.load("lib/account-export.ts").accountExport({ id: "alice", sessionVersion: 0 }, new AbortController().signal).getReader();
  const first = await reader.read(); assert.match(new TextDecoder().decode(first.value), /profile/);
  f.users.get("alice").sessionVersion = 1;
  let remainder = ""; while (true) { const next = await reader.read(); if (next.done) break; remainder += new TextDecoder().decode(next.value); }
  assert.match(remainder, /"type":"error"/); assert.doesNotMatch(remainder, /"type":"complete"/);
});

test("cancelled exports stop database reads and aborted requests close without a completion claim", async () => {
  const f = fixture(); const reader = f.load("lib/account-export.ts").accountExport({ id: "alice" }, new AbortController().signal).getReader();
  await reader.read(); await reader.cancel(); const count = f.calls.length; await new Promise((r) => setTimeout(r, 10)); assert.equal(f.calls.length, count);
  const stopped = new AbortController(); stopped.abort();
  const output = await new Response(f.load("lib/account-export.ts").accountExport({ id: "alice" }, stopped.signal)).text(); assert.equal(output, "");
});

test("export route denies anonymous users and applies shared hourly caps before streaming", async () => {
  const f = fixture(), GET = f.load("app/api/account/export/route.ts").GET;
  f.as(null); assert.equal((await GET(new Request("https://example.test/api/account/export"))).status, 401);
  f.as({ id: "alice", sessionVersion: 0 });
  for (let i = 0; i < 2; i++) { const result = await GET(new Request("https://example.test/api/account/export")); assert.equal(result.status, 200); assert.equal(result.headers.get("cache-control"), "private, no-store"); assert.match(await result.text(), /"type":"complete"/); }
  const denied = await GET(new Request("https://example.test/api/account/export")); assert.equal(denied.status, 429); assert.ok(Number(denied.headers.get("retry-after")) > 0);
});

test("public contact configuration never renders control characters or an unsafe mailto target", () => {
  for (const value of ["private@example.test\r\nBcc:someone@example.test", "javascript:alert(1)", "<img>@bad"]) assert.equal(createLoader({}, { SITE_CONTACT_EMAIL: value })("lib/site-contact.ts").siteContact().email, null);
  assert.deepEqual(plain(createLoader({}, { SITE_OPERATOR_NAME: "Example operator", SITE_CONTACT_EMAIL: "help@example.test" })("lib/site-contact.ts").siteContact()), { name: "Example operator", email: "help@example.test" });
});
