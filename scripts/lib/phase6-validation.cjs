const { indexes } = require("./phase4-indexes.cjs");
const expectedIndexes = [...indexes,
  { collection: "User", index: { name: "User_email_unique", key: { email: 1 }, unique: true } },
  { collection: "Account", index: { name: "Account_provider_identity_unique", key: { provider: 1, providerAccountId: 1 }, unique: true } },
  { collection: "TemplateFile", index: { name: "TemplateFile_project_unique", key: { playgroundId: 1 }, unique: true } },
  { collection: "StarMark", index: { name: "StarMark_owner_project_unique", key: { userId: 1, playgroundId: 1 }, unique: true } },
];
function explicitDatabase(uri, database) {
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(database ?? "") || ["admin", "local", "config"].includes(database.toLowerCase())) throw Error("Choose an explicit application database.");
  const matched = typeof uri === "string" && /^mongodb(?:\+srv)?:\/\/[^/\s]+\/([^?\s/]+)(?:\?|$)/.exec(uri);
  if (!matched || decodeURIComponent(matched[1]) !== database) throw Error("The explicit validation URI must target the named database.");
  return uri;
}
async function inspectIndexes(client) {
  const issues = [], loaded = new Map();
  for (const { collection, index } of expectedIndexes) {
    if (!loaded.has(collection)) {
      const found = await client.$runCommandRaw({ listCollections: 1, filter: { name: collection }, nameOnly: true, cursor: {} });
      loaded.set(collection, found.cursor.firstBatch.length ? (await client.$runCommandRaw({ listIndexes: collection, cursor: {} })).cursor.firstBatch : []);
    }
    const match = loaded.get(collection).find(candidate => JSON.stringify(candidate.key) === JSON.stringify(index.key) && !candidate.partialFilterExpression && !candidate.sparse && Boolean(candidate.unique) === Boolean(index.unique) && (index.expireAfterSeconds === undefined || candidate.expireAfterSeconds === index.expireAfterSeconds));
    if (!match) issues.push(collection + ":" + index.name);
  }
  return { passed: issues.length === 0, missingOrConflicting: issues };
}
function validationOrigin(input) {
  const url = new URL(input);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw Error("Use an explicit HTTPS origin, or a loopback HTTP origin, without credentials or paths.");
  return url.origin;
}
async function anonymousSmoke(input) {
  const origin = validationOrigin(input), results = [];
  async function check(pathname, expected, verify) {
    const response = await fetch(origin + pathname, { redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { Accept: "application/json, text/html", "User-Agent": "VibeCode-ReadOnly-Validation/1" } });
    let passed = Array.isArray(expected) ? expected.includes(response.status) : response.status === expected;
    if (verify) passed = Boolean(await verify(response)) && passed;
    await response.body?.cancel().catch(() => {});
    results.push({ path: pathname, status: response.status, passed });
  }
  await check("/api/health/live", 200, async response => (await response.json()).status === "ok" && response.headers.get("cache-control")?.includes("no-store"));
  await check("/api/health/ready", 200, async response => (await response.json()).status === "ready");
  for (const pathname of ["/", "/privacy", "/terms", "/help", "/auth/sign-in"]) await check(pathname, 200, response => response.headers.get("cross-origin-opener-policy") === "same-origin" && response.headers.get("cross-origin-embedder-policy") === "require-corp");
  for (const pathname of ["/dashboard", "/settings"]) await check(pathname, [302, 303, 307, 308], response => {
    const target = new URL(response.headers.get("location"), origin), source = new URL(origin);
    const local = host => ["localhost", "127.0.0.1", "[::1]"].includes(host);
    const same = target.origin === origin || (local(target.hostname) && local(source.hostname) && target.port === source.port && target.protocol === source.protocol);
    return same && target.pathname === "/auth/sign-in";
  });
  for (const pathname of ["/api/account/export", "/api/template/synthetic-private-project"]) await check(pathname, 401);
  return { passed: results.every(result => result.passed), results };
}
module.exports = { expectedIndexes, explicitDatabase, inspectIndexes, validationOrigin, anonymousSmoke };
