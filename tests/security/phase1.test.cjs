const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { createLoader } = require("./helpers.cjs");
const { attachUsageDatabase } = require("./usage-fixture.cjs");
const ts = require("typescript");

const root = path.resolve(__dirname, "../..");
const plain = (value) => JSON.parse(JSON.stringify(value));


// Load the real application functions with explicit substitutes at external
// boundaries. An unexpected import fails instead of reaching a real database.
function load(file, mocks = {}, env = {}, globals = {}) {
  return createLoader(mocks, env, globals)(file);
}

function selected(record, select) {
  if (!record) return null;
  if (!select) return structuredClone(record);
  return Object.fromEntries(Object.entries(select).map(([key, selection]) => [
    key,
    selection === true ? structuredClone(record[key]) :
      Array.isArray(record[key]) ? record[key].map((item) => selected(item, selection.select)) :
        selected(record[key], selection.select),
  ]));
}

function databaseFixture() {
  const projects = new Map([
    ["alice-project", { id: "alice-project", title: "Alice", description: "A", template: "REACT", userId: "alice", templateFiles: [{ id: "alice-files", revision: null, content: "alice code" }] }],
    ["bob-project", { id: "bob-project", title: "Bob", description: "B", template: "VUE", userId: "bob", templateFiles: [{ id: "bob-files", revision: null, content: "bob private code" }] }],
  ]);
  const stars = new Map();
  const calls = [];
  let nextId = 0;
  const matches = (project, where) => project && Object.entries(where).every(([key, value]) => project[key] === value);
  const read = (where) => [...projects.values()].find((project) => matches(project, where));
  const missing = () => { throw new Error("Record not found"); };
  const db = {
    playground: {
      async findUnique(args) { calls.push(["findUnique", plain(args)]); return selected(read(args.where), args.select); },
      async findFirst(args) { calls.push(["findFirst", plain(args)]); return selected(read(args.where), args.select); },
      async findMany(args) { calls.push(["findMany", plain(args)]); return [...projects.values()].filter((p) => matches(p, args.where)).map((p) => structuredClone(p)); },
      async update(args) {
        calls.push(["update", plain(args)]);
        const record = read(args.where) || missing();
        Object.assign(record, args.data);
        return structuredClone(record);
      },
      async delete(args) {
        calls.push(["delete", plain(args)]);
        const record = read(args.where) || missing();
        projects.delete(record.id);
        return structuredClone(record);
      },
      async create(args) {
        calls.push(["create", plain(args)]);
        const record = { id: `new-${++nextId}`, ...structuredClone(args.data), templateFiles: args.data.templateFiles?.create ? [{ ...structuredClone(args.data.templateFiles.create) }] : [] };
        projects.set(record.id, record);
        return structuredClone(record);
      },
    },
    starMark: {
      async upsert(args) {
        calls.push(["starUpsert", plain(args)]);
        const key = args.where.userId_playgroundId;
        const id = `${key.userId}:${key.playgroundId}`;
        stars.set(id, { ...(stars.get(id) || args.create), ...args.update });
        return structuredClone(stars.get(id));
      },
      async deleteMany(args) {
        calls.push(["starDelete", plain(args)]);
        const removed = stars.delete(`${args.where.userId}:${args.where.playgroundId}`);
        return { count: Number(removed) };
      },
    },
    templateFile: {
      async updateMany(args) {
        calls.push(["save", plain(args)]);
        const project = projects.get(args.where.playgroundId);
        const file = project?.templateFiles?.[0];
        if (!file || file.id !== args.where.id || project.userId !== args.where.playground.userId) return { count: 0 };
        Object.assign(file, args.data);
        return { count: 1 };
      },
      async upsert(args) {
        calls.push(["save", plain(args)]);
        const project = projects.get(args.where.playgroundId) || missing();
        const content = project.templateFiles?.length ? args.update.content : args.create.content;
        project.templateFiles = [{ content }];
        return { playgroundId: project.id, content };
      },
    },
  };
  attachUsageDatabase(db, projects, [stars]);
  return { db, projects, stars, calls };
}

function dashboardFixture(user = { id: "alice" }) {
  const fixture = databaseFixture();
  const revalidated = [];
  const actions = load("modules/dashboard/actions/index.ts", {
    zod: require("zod"),
    "@/lib/db": { db: fixture.db },
    "@/modules/auth/actions": { currentUser: async () => user },
    "next/cache": { revalidatePath: (value) => revalidated.push(value) },
  });
  return { ...fixture, actions, revalidated };
}

const actionArguments = {
  getAllPlaygroundForUser: [],
  createPlayground: [{ title: "Created", template: "REACT" }],
  deleteProjectById: ["alice-project"],
  editProjectById: ["alice-project", { title: "Edited", description: "Edited" }],
  duplicateProjectById: ["alice-project"],
  toggleStarMarked: ["alice-project", true],
};

for (const [label, user] of Object.entries({ absent: null, empty: {}, blank: { id: "" }, whitespace: { id: " " }, numeric: { id: 123 } })) {
  for (const [name, args] of Object.entries(actionArguments)) {
    test(`${name} rejects ${label} identity before database access`, async () => {
      const { actions, calls } = dashboardFixture(user);
      await assert.rejects(() => actions[name](...args), /signed in/);
      assert.equal(calls.length, 0);
    });
  }
}

for (const name of ["deleteProjectById", "editProjectById", "duplicateProjectById"]) {
  test(`${name} cannot change or copy another owner's project`, async () => {
    const { actions, projects, revalidated } = dashboardFixture();
    const before = plain([...projects]);
    const args = name === "editProjectById" ? ["bob-project", { title: "Stolen", description: "Changed" }] : ["bob-project"];
    await assert.rejects(() => actions[name](...args), /not found/i);
    assert.deepEqual(plain([...projects]), before);
    assert.deepEqual(revalidated, []);
  });
}

test("an owner can list, create, edit, duplicate, and delete their projects", async () => {
  const { actions, projects, calls, revalidated } = dashboardFixture();
  const list = await actions.getAllPlaygroundForUser();
  assert.deepEqual(list.map((p) => p.id), ["alice-project"]);
  const created = await actions.createPlayground({ title: "Created", template: "HONO" });
  assert.equal(created.userId, "alice");
  await actions.editProjectById(created.id, { title: "Renamed", description: "Updated" });
  assert.equal(projects.get(created.id).title, "Renamed");
  const copy = await actions.duplicateProjectById(created.id);
  assert.equal(copy.title, "Renamed (Copy)");
  assert.equal(copy.userId, "alice");
  await actions.deleteProjectById(created.id);
  assert.equal(projects.has(created.id), false);
  assert.equal(projects.get("bob-project").title, "Bob");
  for (const [name, args] of calls.filter(([name]) => ["update", "delete"].includes(name))) {
    assert.equal(args.where.userId, "alice", `${name} must check ownership in the write itself`);
  }
  assert.equal(revalidated.length, 4);
});

for (const extra of [{ userId: "bob" }, { user: { update: { role: "ADMIN" } } }, { templateFiles: { deleteMany: {} } }]) {
  test(`edit rejects extra fields: ${Object.keys(extra)[0]}`, async () => {
    const { actions, calls, projects } = dashboardFixture();
    await assert.rejects(() => actions.editProjectById("alice-project", { title: "Changed", description: "Changed", ...extra }));
    assert.equal(calls.length, 0);
    assert.equal(projects.get("alice-project").title, "Alice");
  });
}

test("create rejects client-supplied ownership and invalid templates", async () => {
  const { actions, calls } = dashboardFixture();
  await assert.rejects(() => actions.createPlayground({ title: "Owned", template: "REACT", userId: "bob" }));
  await assert.rejects(() => actions.createPlayground({ title: "Owned", template: "INVALID" }));
  assert.equal(calls.length, 0);
});

test("object-shaped IDs cannot broaden a project query", async () => {
  const { actions, calls } = dashboardFixture();
  await assert.rejects(() => actions.deleteProjectById({ not: "nonexistent" }));
  await assert.rejects(() => actions.duplicateProjectById({ contains: "project" }));
  assert.equal(calls.length, 0);
});

test("favourites enforce ownership and tolerate repeated desired states", async () => {
  const { actions, stars } = dashboardFixture();
  assert.equal((await actions.toggleStarMarked("bob-project", true)).success, false);
  assert.equal(stars.size, 0);
  for (let i = 0; i < 2; i++) assert.equal((await actions.toggleStarMarked("alice-project", true)).success, true);
  assert.equal(stars.size, 1);
  for (let i = 0; i < 2; i++) assert.equal((await actions.toggleStarMarked("alice-project", false)).success, true);
  assert.equal(stars.size, 0);
});

const { isAuthenticatedSession } = load("lib/auth-session.ts");
for (const [label, session] of Object.entries({
  absent: null,
  configError: { message: "There was a problem with the server configuration." },
  explicitError: { user: { id: "alice" }, error: "Configuration" },
  missingId: { user: { email: "alice@example.test" } },
  blankId: { user: { id: " " } },
  wrongIdType: { user: { id: 42 } },
})) {
  test(`session validation rejects ${label}`, () => assert.equal(isAuthenticatedSession(session), false));
}

test("a valid session remains usable", () => {
  assert.equal(isAuthenticatedSession({ user: { id: "alice", role: "USER" } }), true);
});

function sharedAuthConfig() {
  return load("auth.config.ts", {
    "next-auth/providers/github": { default: (options) => ({ id: "github", ...options }) },
    "next-auth/providers/google": { default: (options) => ({ id: "google", ...options }) },
  }).default;
}

function middlewareFixture() {
  return load("middleware.ts", {
    "next/server": { NextResponse: { next: () => null } },
    "next-auth": { default: () => ({ auth: (callback) => callback }) },
    "@/routes": { DEFAULT_LOGIN_REDIRECT: "/", apiAuthPrefix: "/api/auth", publicRoutes: [], authRoutes: ["/auth/sign-in"] },
    "./auth.config": { default: sharedAuthConfig() },
    "@/lib/auth-session": { isAuthenticatedSession },
  }).default;
}

test("configuration error objects cannot pass middleware", async () => {
  const middleware = middlewareFixture();
  const auth = { message: "Synthetic configuration error" };
  const page = middleware({ nextUrl: new URL("https://example.test/dashboard"), auth });
  assert.equal(page.status, 302);
  assert.equal(page.headers.get("location"), "https://example.test/auth/sign-in");
  const api = middleware({ nextUrl: new URL("https://example.test/api/ai/generate"), auth });
  assert.equal(api.status, 401);
  assert.deepEqual(await api.json(), { error: "Unauthorized" });
});

test("real OAuth paths stay public without exempting similarly named APIs", () => {
  const middleware = middlewareFixture();
  for (const pathname of ["/auth/sign-in", "/api/auth/session", "/api/auth/callback/google", "/api/auth/callback/github"]) {
    assert.equal(middleware({ nextUrl: new URL(pathname, "https://example.test"), auth: null }), null);
  }
  assert.equal(middleware({ nextUrl: new URL("https://example.test/api/auth-unrelated"), auth: null }).status, 401);
});

test("the shared callback supplies the same user ID and role to middleware and server", () => {
  const config = sharedAuthConfig();
  assert.deepEqual(plain(config.providers.map((p) => p.id)), ["github", "google"]);
  assert.equal(config.session.strategy, "jwt");
  const session = config.callbacks.session({ session: { user: { name: "Alice" } }, token: { sub: "alice", role: "PREMIUM_USER" } });
  assert.equal(session.user.id, "alice");
  assert.equal(session.user.role, "PREMIUM_USER");
  assert.equal(middlewareFixture()({ nextUrl: new URL("https://example.test/dashboard"), auth: session }), null);
  assert.equal(middlewareFixture()({ nextUrl: new URL("https://example.test/auth/sign-in"), auth: session }), null);
  const malformed = config.callbacks.session({ session: { user: { name: "Alice" } }, token: {} });
  assert.equal(isAuthenticatedSession(malformed), false);
});

test("currentUser rejects auth errors and has no arbitrary-user lookup exports", async () => {
  for (const session of [null, { message: "Configuration error" }, { user: { email: "alice@example.test" } }]) {
    const helpers = load("modules/auth/actions/index.ts", { "server-only": {}, "@/auth": { auth: async () => session }, "@/lib/auth-session": { isAuthenticatedSession } });
    assert.equal(await helpers.currentUser(), undefined);
    assert.deepEqual(Object.keys(helpers), ["currentUser"]);
  }
  const helpers = load("modules/auth/actions/index.ts", { "server-only": {}, "@/auth": { auth: async () => ({ user: { id: "alice", role: "USER" } }) }, "@/lib/auth-session": { isAuthenticatedSession } });
  assert.equal((await helpers.currentUser()).id, "alice");
});

test("internal auth modules are server-only modules, not Server Actions", () => {
  for (const file of ["modules/auth/actions/index.ts", "modules/auth/data/index.ts"]) {
    const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), "utf8"), ts.ScriptTarget.Latest, true);
    assert.equal(source.statements.some((n) => ts.isExpressionStatement(n) && ts.isStringLiteral(n.expression) && n.expression.text === "use server"), false);
    assert.equal(source.statements.some((n) => ts.isImportDeclaration(n) && n.moduleSpecifier.text === "server-only"), true);
  }
});

test("the JWT user lookup selects profile fields without accounts or tokens", async () => {
  const record = { id: "alice", name: "Alice", email: "alice@example.test", role: "USER", accounts: [{ accessToken: "SYNTHETIC-ONLY", refreshToken: "SYNTHETIC-ONLY" }] };
  const queries = [];
  const helpers = load("modules/auth/data/index.ts", { "server-only": {}, "@/lib/db": { db: { user: { findUnique: async (args) => { queries.push(plain(args)); return selected(record, args.select); } } } } });
  const result = await helpers.getUserById("alice");
  assert.deepEqual(Object.keys(result).sort(), ["disabled", "email", "id", "image", "name", "role", "sessionVersion"]);
  assert.deepEqual(queries[0].where, { id: "alice" });
  assert.equal("accounts" in queries[0].select, false);
  assert.equal("getAccountByUserId" in helpers, false);
});

for (const provider of ["google", "github"]) {
  test(`${provider} sign-in and JWT/session profile behavior are preserved`, async () => {
    let options;
    const writes = [];
    const user = { id: "alice", name: "Alice", email: "alice@example.test", role: "USER" };
    const db = {
      user: { findUnique: async () => null, create: async (args) => { writes.push(args); return user; } },
      account: { findUnique: async () => null, create: async (args) => { writes.push(args); return args.data; } },
    };
    const policy = load("modules/auth/lib/account-policy.ts", { "@/lib/db": { db } });
    const sessions = load("modules/auth/lib/session-policy.ts");
    load("auth.ts", {
      "next/headers": { cookies: async () => ({ get: () => undefined }) },
      "./modules/auth/lib/adapter": { authAdapter: {} },
      "./modules/auth/lib/account-policy": policy,
      "./modules/auth/lib/session-policy": sessions,
      "next-auth": { default: (config) => { options = config; return { auth: async () => null }; } },
      "@auth/prisma-adapter": { PrismaAdapter: () => ({}) },
      "./auth.config": { default: sharedAuthConfig() },
      "./lib/db": { db },
      "./modules/auth/data": { getUserById: async () => user },
    });
    const account = { type: "oauth", provider, providerAccountId: "provider-user", access_token: "SYNTHETIC", session_state: "state" };
    assert.equal(await options.callbacks.signIn({ user, account, profile: { email_verified: true } }), true);
    assert.equal(writes[0].data.accounts.create.provider, provider);
    assert.equal(writes[0].data.accounts.create.accessToken, "SYNTHETIC");
    db.user.findUnique = async () => user;
    db.account.findUnique = async () => ({ userId: "alice", user });
    assert.equal(await options.callbacks.signIn({ user, account, profile: { email_verified: true } }), true);
    assert.equal(writes.length, 1, "returning login must not create another account");
    const token = await options.callbacks.jwt({ token: { sub: "alice" } });
    assert.equal(token.role, "USER");
    const session = options.callbacks.session({ session: { user: { name: user.name, email: user.email, image: "synthetic-avatar" } }, token });
    assert.equal(session.user.id, "alice");
    assert.equal(session.user.name, user.name);
    assert.equal(session.user.email, user.email);
    assert.equal(session.user.image, "synthetic-avatar");
    assert.equal("accessToken" in session.user, false);
    assert.equal("refreshToken" in session.user, false);
    assert.equal(await options.callbacks.signIn({ user: {}, account: { ...account, provider: "unsupported" } }), false);
  });
}

test("protected template and AI routes reject anonymous users before queries or provider calls", async () => {
  for (const file of ["app/api/template/[id]/route.ts", "app/api/ai/generate/route.ts"]) {
    const fixture = databaseFixture();
    const route = load(file, {
      "next/server": { NextResponse: Response },
      "@/lib/db": { db: fixture.db },
      "@/modules/auth/actions": { currentUser: async () => undefined },
      "@/lib/starter-templates": { getStarterTemplate: () => ({}) },
    });
    const response = route.GET ? await route.GET(new Request("https://example.test"), { params: Promise.resolve({ id: "alice-project" }) }) : await route.POST(new Request("https://example.test", { method: "POST" }));
    assert.equal(response.status, 401);
    assert.equal(fixture.calls.length, 0);
  }
});

test("template access and existing code load/save remain owner-scoped", async () => {
  const fixture = databaseFixture();
  const mocks = { "@/lib/db": { db: fixture.db }, "@/modules/auth/actions": { currentUser: async () => ({ id: "alice" }) } };
  const route = load("app/api/template/[id]/route.ts", { ...mocks, "next/server": { NextResponse: Response }, "@/lib/starter-templates": { getStarterTemplate: (template) => ({ folderName: template, items: [] }) } });
  assert.equal((await route.GET(new Request("https://example.test"), { params: Promise.resolve({ id: "bob-project" }) })).status, 404);
  assert.equal((await route.GET(new Request("https://example.test"), { params: Promise.resolve({ id: "alice-project" }) })).status, 200);
  const actions = load("modules/playground/actions/index.ts", mocks);
  assert.equal(await actions.getPlaygroundById("bob-project"), null);
  assert.equal((await actions.SaveUpdatedCode("bob-project", { folderName: "Root", items: [] }, null)).success, false);
  assert.equal((await actions.getPlaygroundById("alice-project")).title, "Alice");
  assert.equal((await actions.SaveUpdatedCode("alice-project", { folderName: "Root", items: [] }, null)).success, true);
  assert.equal(fixture.projects.get("bob-project").templateFiles[0].content, "bob private code");
});

test("AI generation still works for the owner and cannot spend on another owner's project", async () => {
  const fixture = databaseFixture();
  const providerCalls = [];
  const change = { path: "src/App.jsx", content: "export default function App() { return null; }" };
  const route = load("app/api/ai/generate/route.ts", {
    "next/server": { NextResponse: Response },
    "@/lib/db": { db: fixture.db },
    "@/modules/auth/actions": { currentUser: async () => ({ id: "alice" }) },
  }, { NVIDIA_API_KEY: "nvapi-synthetic-test-key", NVIDIA_MODEL: "synthetic/editor-model" }, {
    fetch: async (url, options) => {
      providerCalls.push({ url, body: JSON.parse(options.body) });
      return Response.json({ choices: [{ message: { content: JSON.stringify({ summary: "Updated", changes: [change] }) } }] });
    },
  });
  const request = (projectId) => new Request("https://example.test/api/ai/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, prompt: "Update the UI", files: [{ path: "src/App.jsx", content: "original" }], sharingConsent: "nvidia-v1" }),
  });
  assert.equal((await route.POST(request("bob-project"))).status, 404);
  assert.equal(providerCalls.length, 0);
  const response = await route.POST(request("alice-project"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { summary: "Updated", changes: [change] });
  assert.equal(providerCalls.length, 1);
  assert.equal(providerCalls[0].url, "https://integrate.api.nvidia.com/v1/chat/completions");
});

test("WebContainer cross-origin isolation headers are preserved", async () => {
  const config = load("next.config.ts").default;
  const headers = (await config.headers())[0].headers;
  assert.equal(headers.find((h) => h.key === "Cross-Origin-Opener-Policy").value, "same-origin");
  assert.equal(headers.find((h) => h.key === "Cross-Origin-Embedder-Policy").value, "require-corp");
});

test("runtime security dependencies are pinned to the selected patched releases", () => {
  const manifest = require(path.join(root, "package.json"));
  const lock = require(path.join(root, "package-lock.json"));
  const expected = { next: "15.5.31", "next-auth": "5.0.0-beta.32", "@auth/prisma-adapter": "2.11.3", sharp: "0.35.6" };
  for (const [name, version] of Object.entries(expected)) {
    assert.equal(manifest.dependencies[name], version);
    assert.equal(lock.packages[`node_modules/${name}`].version, version);
  }
  for (const [location, pkg] of Object.entries(lock.packages)) {
    if (location.endsWith("node_modules/@auth/core")) assert.equal(pkg.version, "0.41.3");
    if (location.endsWith("node_modules/sharp")) assert.equal(pkg.version, "0.35.6");
  }
});

test("patched native image processing can still encode and resize an image", async () => {
  const sharp = require("sharp");
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#336699" } }).png().toBuffer();
  const jpeg = await sharp(png).resize(2, 2).jpeg().toBuffer();
  const metadata = await sharp(jpeg).metadata();
  assert.equal(metadata.width, 2);
  assert.equal(metadata.height, 2);
  assert.equal(metadata.format, "jpeg");
});
