const assert = require("node:assert/strict");
const test = require("node:test");
const { createLoader, plain } = require("./helpers.cjs");

const user = (id, email = `${id}@example.test`) => ({ id, email, name: id, image: null, role: "USER", disabled: null, sessionVersion: null });
const account = (provider = "google", id = "provider-alice") => ({ type: provider === "google" ? "oidc" : "oauth", provider, providerAccountId: id, access_token: "SYNTHETIC", token_type: "bearer" });
const uniqueError = () => Object.assign(new Error("Unique identity"), { code: "P2002" });

function identityFixture(initialUsers = [], initialAccounts = []) {
  const users = new Map(initialUsers.map((record) => [record.id, structuredClone(record)]));
  const accounts = new Map(initialAccounts.map((record) => [`${record.provider}:${record.providerAccountId}`, structuredClone(record)]));
  const calls = [];
  let counter = 0;
  const matches = (record, where) => !!record && Object.entries(where).every(([key, value]) => {
    if (key === "AND") return value.every((part) => matches(record, part));
    if (key === "OR") return value.some((part) => matches(record, part));
    if (value && typeof value === "object" && "isSet" in value) return Object.hasOwn(record, key) === value.isSet;
    return Object.hasOwn(record, key) && record[key] === value;
  });
  const db = {
    user: {
      async findUnique(args) {
        calls.push(["userRead", plain(args)]);
        const record = structuredClone([...users.values()].find((u) => matches(u, args.where)) ?? null);
        if (record && args.select?.accounts) record.accounts = [...accounts.values()].filter(a => a.userId === record.id).map(({ provider }) => ({ provider }));
        return record;
      },
      async create({ data }) {
        calls.push(["userCreate", plain(data)]);
        const identity = data.accounts?.create;
        if ([...users.values()].some((u) => u.email === data.email) || (identity && accounts.has(`${identity.provider}:${identity.providerAccountId}`))) throw uniqueError();
        const created = { ...user(`new-${++counter}`, data.email), name: data.name ?? null, image: data.image ?? null };
        users.set(created.id, created);
        if (identity) accounts.set(`${identity.provider}:${identity.providerAccountId}`, { id: `account-${counter}`, userId: created.id, ...identity });
        return structuredClone(created);
      },
      async update({ where, data, select }) {
        calls.push(["userUpdate", plain({ where, data })]);
        const current = [...users.values()].find((record) => matches(record, where));
        if (!current) throw Object.assign(new Error("Session owner changed"), { code: "P2025" });
        const identity = data.accounts?.create;
        if (identity && accounts.has(`${identity.provider}:${identity.providerAccountId}`)) throw uniqueError();
        Object.assign(current, Object.fromEntries(Object.entries(data).filter(([key, value]) => key !== "accounts" && value !== undefined)));
        if (identity) accounts.set(`${identity.provider}:${identity.providerAccountId}`, { id: `account-${++counter}`, ...identity, userId: current.id });
        return select?.accounts ? { accounts: [...accounts.values()].filter((record) => record.userId === current.id && matches(record, select.accounts.where)).map((record) => structuredClone(record)) } : structuredClone(current);
      },
    },
    account: {
      async findUnique(args) { calls.push(["accountRead", plain(args)]); const key = args.where.provider_providerAccountId; const found = accounts.get(`${key.provider}:${key.providerAccountId}`); return found ? structuredClone({ ...found, ...(args.include?.user ? { user: users.get(found.userId) } : {}) }) : null; },
      async create({ data }) { calls.push(["accountCreate", plain(data)]); const key = `${data.provider}:${data.providerAccountId}`; if (accounts.has(key)) throw uniqueError(); const stored = { id: `account-${++counter}`, ...data }; accounts.set(key, stored); return structuredClone(stored); },
    },
  };
  const load = createLoader({ "@/lib/db": { db } });
  return { users, accounts, db, calls, load, policy: load("modules/auth/lib/account-policy.ts") };
}

test("matching email cannot attach an unlinked provider during anonymous sign-in", async () => {
  const f = identityFixture([user("alice")]);
  const result = await f.policy.authorizeOAuthSignIn({ user: user("oauth", "alice@example.test"), account: account(), profile: { email_verified: true } });
  assert.equal(result, "/auth/sign-in?error=OAuthAccountNotLinked");
  assert.equal(f.accounts.size, 0);
});

for (const [original, attempted] of [["google", "github"], ["github", "google"]]) {
  test(`${attempted} with an existing ${original} email offers a safe recovery path`, async () => {
    const f = identityFixture([user("alice")], [{ ...account(original), userId: "alice" }]);
    const result = await f.policy.authorizeOAuthSignIn({ user: user("oauth", "alice@example.test"), account: account(attempted), profile: { email_verified: true } });
    assert.equal(result, "/auth/sign-in?error=OAuthAccountNotLinked&provider=" + attempted);
    assert.equal(f.users.size, 1);
    assert.equal(f.accounts.size, 1);
    assert.equal(f.calls.some(([name]) => /Create|Update/.test(name)), false);
  });
}

test("recovery accepts only existing identities and cannot register an unrelated account", async () => {
  const f = identityFixture([user("alice")], [{ ...account(), userId: "alice" }]);
  const input = { user: user("oauth"), account: account("google", "unrelated"), profile: { email_verified: true }, existingOnly: true };
  assert.equal(await f.policy.authorizeOAuthSignIn(input), "/auth/sign-in?error=OAuthAccountNotLinked&provider=github&retry=1");
  assert.equal(f.users.size, 1);
  assert.equal(f.accounts.size, 1);
  assert.equal(await f.policy.authorizeOAuthSignIn({ ...input, account: account() }), true);
  f.users.get("alice").disabled = true;
  assert.equal(await f.policy.authorizeOAuthSignIn({ ...input, account: account() }), false);
});

for (const verified of [undefined, false, "true"]) {
  test(`new identities reject non-verified email evidence: ${String(verified)}`, async () => {
    const f = identityFixture();
    assert.equal(await f.policy.authorizeOAuthSignIn({ user: user("oauth"), account: account(), profile: { email_verified: verified } }), false);
    assert.equal(f.users.size, 0);
  });
}

test("verified new identities are created with their account in one nested write", async () => {
  const f = identityFixture();
  assert.equal(await f.policy.authorizeOAuthSignIn({ user: user("oauth"), account: account(), profile: { email_verified: true } }), true);
  assert.equal(f.users.size, 1); assert.equal(f.accounts.size, 1);
  assert.equal(f.calls.filter(([name]) => name === "userCreate").length, 1);
  assert.equal(f.calls.some(([name]) => name === "accountCreate"), false);
});

test("returning sign-in follows the provider subject instead of a changed email", async () => {
  const f = identityFixture([user("alice")], [{ ...account(), userId: "alice", id: "stored" }]);
  assert.equal(await f.policy.authorizeOAuthSignIn({ user: user("oauth", "changed@example.test"), account: account(), profile: {} }), true);
  assert.equal(f.users.size, 1);
});

test("a disabled identity and a provider linked to another active session are rejected", async () => {
  const f = identityFixture([{ ...user("alice"), disabled: true }, user("bob")], [{ ...account(), userId: "alice" }]);
  assert.equal(await f.policy.authorizeOAuthSignIn({ user: user("oauth"), account: account() }), false);
  f.users.get("alice").disabled = false;
  assert.equal(await f.policy.authorizeOAuthSignIn({ user: user("oauth"), account: account(), sessionUserId: "bob" }), "/auth/sign-in?error=AccountLinkConflict");
});

test("linking requires a valid explicit intent for the authenticated owner", async () => {
  const f = identityFixture([user("alice")]);
  const input = { user: user("oauth", "another-verified@example.test"), account: account("github"), profile: { email_verified: true }, sessionUserId: "alice" };
  assert.equal(await f.policy.authorizeOAuthSignIn(input), "/auth/sign-in?error=AccountLinkRequired");
  assert.equal(await f.policy.authorizeOAuthSignIn({ ...input, linkIntent: null }), "/auth/sign-in?error=AccountLinkExpired");
  assert.equal(await f.policy.authorizeOAuthSignIn({ ...input, linkIntent: { userId: "bob", sessionVersion: 0 } }), false);
  assert.equal(f.accounts.size, 0);
  assert.equal(await f.policy.authorizeOAuthSignIn({ ...input, linkIntent: { userId: "alice", sessionVersion: 0 } }), true);
  assert.equal([...f.accounts.values()][0].userId, "alice");
});

test("explicit linking cannot merge an email already owned by a different account", async () => {
  const f = identityFixture([user("alice"), user("bob")]);
  const result = await f.policy.authorizeOAuthSignIn({ user: user("oauth", "bob@example.test"), account: account("github"), profile: { email_verified: true }, sessionUserId: "alice", linkIntent: { userId: "alice", sessionVersion: 0 } });
  assert.equal(result, "/auth/sign-in?error=AccountLinkConflict");
  assert.equal(f.accounts.size, 0);
});

test("simultaneous first sign-ins for one provider identity reuse only that identity", async () => {
  const f = identityFixture();
  const input = { user: user("oauth"), account: account(), profile: { email_verified: true } };
  assert.deepEqual(await Promise.all([f.policy.authorizeOAuthSignIn(input), f.policy.authorizeOAuthSignIn(input)]), [true, true]);
  assert.equal(f.users.size, 1); assert.equal(f.accounts.size, 1);
});

test("simultaneous different providers with one email do not silently merge", async () => {
  const f = identityFixture();
  const results = await Promise.all(["google", "github"].map((provider) => f.policy.authorizeOAuthSignIn({ user: user("oauth"), account: account(provider), profile: { email_verified: true } })));
  assert.equal(results.filter((result) => result === true).length, 1);
  assert.equal(results.filter((result) => result === "/auth/sign-in?error=OAuthAccountNotLinked").length, 1);
  assert.equal(f.users.size, 1); assert.equal(f.accounts.size, 1);
});

test("repeated linking cannot transfer an existing provider identity", async () => {
  const f = identityFixture([user("alice"), user("bob")]);
  await f.policy.linkAccountToUser(account(), "alice");
  await f.policy.linkAccountToUser(account(), "alice");
  await assert.rejects(() => f.policy.linkAccountToUser(account(), "bob"), /already linked/);
  assert.equal([...f.accounts.values()][0].userId, "alice");
});

test("revoking sessions also invalidates pending link intents", async () => {
  const f = identityFixture([{ ...user("alice"), sessionVersion: 1 }]);
  const result = await f.policy.authorizeOAuthSignIn({ user: user("oauth"), account: account("github"), profile: { email_verified: true }, sessionUserId: "alice", sessionVersion: 1, linkIntent: { userId: "alice", sessionVersion: 0 } });
  assert.equal(result, false); assert.equal(f.accounts.size, 0);
});

test("revocation during linking prevents the nested owner/identity write", async () => {
  const f = identityFixture([user("alice")]);
  const update = f.db.user.update;
  f.db.user.update = async (args) => { f.users.get("alice").sessionVersion = 1; return update(args); };
  await assert.rejects(() => f.policy.authorizeOAuthSignIn({ user: user("oauth"), account: account("github"), profile: { email_verified: true }, sessionUserId: "alice", sessionVersion: 0, linkIntent: { userId: "alice", sessionVersion: 0 } }), /changed/);
  assert.equal(f.accounts.size, 0);
});

test("the adapter preserves camelCase storage and returns standard OAuth token fields", async () => {
  const f = identityFixture([user("alice")]);
  const adapter = f.load("modules/auth/lib/adapter.ts").authAdapter;
  const linked = await adapter.linkAccount({ ...account(), userId: "alice", refresh_token: "SYNTHETIC_REFRESH", token_type: "bearer" });
  const stored = [...f.accounts.values()][0];
  assert.equal(stored.accessToken, "SYNTHETIC"); assert.equal("access_token" in stored, false);
  assert.equal(linked.access_token, "SYNTHETIC"); assert.equal(linked.refresh_token, "SYNTHETIC_REFRESH");
  assert.equal((await adapter.getAccount("provider-alice", "google")).userId, "alice");
  const profile = await adapter.getUserByAccount({ provider: "google", providerAccountId: "provider-alice" });
  assert.equal(profile.emailVerified, null); assert.equal("accounts" in profile, false);
});

test("link intents reject tampering, expiry, provider substitution, and a different key", () => {
  const { createLinkIntent, verifyLinkIntent } = createLoader()("lib/auth-link-intent.ts");
  const key = "synthetic-key-".repeat(4), now = 1_800_000_000_000;
  const token = createLinkIntent("alice", "google", key, now);
  assert.equal(verifyLinkIntent(token, "google", key, now).userId, "alice");
  assert.equal(verifyLinkIntent("X" + token.slice(1), "google", key, now), null);
  assert.equal(verifyLinkIntent(token, "google", key, now + 300_001), null);
  assert.equal(verifyLinkIntent(token, "github", key, now), null);
  assert.equal(verifyLinkIntent(token, "google", "different-key", now), null);
});

test("link cookies default to Secure in production and respect explicit loopback test URLs", () => {
  const production = createLoader({}, { NODE_ENV: "production" })("lib/auth-link-intent.ts");
  assert.equal(production.linkCookieOptions("google").secure, true);
  const local = createLoader({}, { NODE_ENV: "production", AUTH_URL: "http://localhost:1234" })("lib/auth-link-intent.ts");
  assert.equal(local.linkCookieOptions("google").secure, false);
});

function rootCallbacks(lookup, extra = {}) {
  let options;
  createLoader({
    "next-auth": { default: (config) => { options = config; return { auth: async () => null }; } },
    "next/headers": { cookies: async () => ({ get: () => undefined, set() {} }) },
    "./auth.config": { default: { callbacks: {}, providers: [] } },
    "./modules/auth/lib/adapter": { authAdapter: {} },
    "./modules/auth/lib/account-policy": { authorizeOAuthSignIn: async () => true },
    "./modules/auth/data": { getUserById: lookup }, ...extra,
  })("auth.ts");
  return options.callbacks;
}

test("deleted, disabled, and revoked accounts invalidate existing JWT sessions", async () => {
  for (const record of [null, { ...user("alice"), disabled: true }, { ...user("alice"), sessionVersion: 1 }]) {
    assert.equal(await rootCallbacks(async () => record).jwt({ token: { sub: "alice", role: "USER" } }), null);
  }
});

test("legacy users and tokens remain valid until their first revocation", async () => {
  const token = await rootCallbacks(async () => user("alice")).jwt({ token: { sub: "alice", role: "ADMIN" } });
  assert.equal(token.sessionVersion, 0); assert.equal(token.role, "USER");
});

test("client session updates cannot bypass revocation or grant a role", async () => {
  const callbacks = rootCallbacks(async () => ({ ...user("alice"), sessionVersion: 2 }));
  assert.equal(await callbacks.jwt({ token: { sub: "alice", sessionVersion: 1 }, trigger: "update", session: { sessionVersion: 2, role: "ADMIN" } }), null);
  const token = await callbacks.jwt({ token: { sub: "alice", sessionVersion: 2, role: "ADMIN" }, trigger: "update", session: { role: "ADMIN" } });
  assert.equal(token.role, "USER");
  const renewed = await callbacks.jwt({ token: { sub: "alice" }, user: { id: "alice" }, account: account() });
  assert.equal(renewed.sessionVersion, 2);
});

test("database failures reject verification without returning stale claims or private errors", async () => {
  const callbacks = rootCallbacks(async () => { throw new Error("synthetic-private-database-detail"); });
  await assert.rejects(() => callbacks.jwt({ token: { sub: "alice" } }), (error) => error.message === "Session verification is temporarily unavailable.");
});

test("OAuth callbacks consume link cookies on the exact callback path", async () => {
  const calls = [];
  const callback = rootCallbacks(async () => null, { "next/headers": { cookies: async () => ({ get: () => ({ value: "invalid" }), set: (...args) => calls.push(args) }) } });
  await callback.signIn({ user: user("oauth"), account: account() });
  assert.equal(calls[0][2].path, "/api/auth/callback/google"); assert.equal(calls[0][2].maxAge, 0);
});

test("account actions authenticate, bind intent to the owner, and revoke only that owner", async () => {
  let current = { ...user("alice"), sessionVersion: 0 };
  const cookies = [], writes = [], signIns = [];
  const key = "synthetic-link-key-".repeat(3);
  const load = createLoader({
    "next/headers": { cookies: async () => ({ set: (...args) => cookies.push(args) }) },
    "@/auth": { signIn: async (...args) => signIns.push(args) },
    ".": { currentUser: async () => current },
    "@/lib/db": { db: { user: { updateMany: async (args) => { writes.push(plain(args)); return { count: 1 }; } } } },
  }, { AUTH_SECRET: key, AUTH_URL: "https://example.test" });
  const actions = load("modules/auth/actions/account.ts");
  await actions.linkGoogleAccount();
  assert.equal(signIns[0][0], "google");
  assert.equal(cookies[0][2].httpOnly, true); assert.equal(cookies[0][2].secure, true);
  assert.equal(load("lib/auth-link-intent.ts").verifyLinkIntent(cookies[0][1], "google", key).userId, "alice");
  assert.equal((await actions.revokeAllSessions()).success, true);
  assert.equal(writes[0].where.id, "alice"); assert.equal(writes[0].data.sessionVersion, 1);
  current = undefined;
  await assert.rejects(() => actions.linkGitHubAccount(), /sign in/);
  await assert.rejects(() => actions.revokeAllSessions(), /sign in/);
  assert.equal(writes.length, 1); assert.equal(cookies.length, 1);
});

test("GitHub selects a verified email instead of trusting the public profile", async () => {
  const calls = [];
  const load = createLoader({}, {}, { fetch: async (url, options) => {
    calls.push([url, options]);
    return Response.json(url.endsWith("/emails") ? [
      { email: "unverified@example.test", primary: true, verified: false },
      { email: "verified@example.test", primary: false, verified: true },
    ] : { id: 123, login: "synthetic", email: "unverified@example.test" });
  } });
  const result = await load("lib/github-profile.ts").getVerifiedGitHubProfile("synthetic-token");
  assert.equal(result.email, "verified@example.test"); assert.equal(result.email_verified, true);
  assert.deepEqual(calls.map(([url]) => url), ["https://api.github.com/user", "https://api.github.com/user/emails"]);
  assert.ok(calls.every(([, options]) => options.signal instanceof AbortSignal));
});

test("GitHub sign-in fails safely when verification cannot be obtained", async () => {
  for (const denied of [false, true]) {
    const profile = createLoader({}, {}, { fetch: async (url) => denied ? new Response("", { status: 503 }) : Response.json(url.endsWith("/emails") ? [{ email: "unverified@example.test", verified: false }] : { id: 123, login: "synthetic" }) })("lib/github-profile.ts");
    await assert.rejects(() => profile.getVerifiedGitHubProfile("synthetic-token"), /verif/i);
  }
});

function signInPage(session) {
  return createLoader({
    "@/auth": { auth: async () => session },
    "next/navigation": { redirect: (path) => { throw new Error(`redirect:${path}`); } },
    "@/modules/auth/components/sign-in-form-client": { default: () => null },
  })("app/(auth)/auth/sign-in/page.tsx").default;
}

test("a revoked session can reach sign-in while a verified session keeps its redirect", async () => {
  const result = await signInPage(null)({ searchParams: Promise.resolve({}) });
  assert.ok(result);
  await assert.rejects(() => signInPage({ user: { id: "alice" } })({ searchParams: Promise.resolve({}) }), /redirect:\//);
});

test("account-link errors remain visible even with an authenticated session", async () => {
  const result = await signInPage({ user: { id: "alice" } })({ searchParams: Promise.resolve({ error: "OAuthAccountNotLinked" }) });
  assert.ok(result);
});
