const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const root = path.resolve(__dirname, "..");
const secret = "phase1-synthetic-test-secret-not-a-production-secret";
let checks = 0;

async function availablePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function withServer(authSecret, run) {
  const port = await availablePort();
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: root,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      // Override dotenv only in this child. Never connect tests to production.
      DATABASE_URL: "mongodb://127.0.0.1:9/phase1_test?directConnection=true&serverSelectionTimeoutMS=100",
      AUTH_SECRET: authSecret,
      NEXTAUTH_SECRET: authSecret,
      AUTH_URL: origin,
      NEXTAUTH_URL: origin,
      AUTH_GOOGLE_ID: "synthetic-google-id",
      AUTH_GOOGLE_SECRET: "synthetic-google-secret",
      AUTH_GITHUB_ID: "synthetic-github-id",
      AUTH_GITHUB_SECRET: "synthetic-github-secret",
      CEREBRAS_API_KEY: "",
      NVIDIA_API_KEY: "",
      NVIDIA_MODEL: "",
      GROQ_API_KEY: "",
    },
  });
  let logs = "";
  let startupError;
  child.on("error", (error) => { startupError = error; });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => { logs = (logs + data).slice(-5000); });
  const request = (url, options = {}) => {
    const target = new URL(url, origin);
    assert.equal(target.origin, origin, "HTTP checks must stay on the isolated local server");
    return fetch(target, { redirect: "manual", signal: AbortSignal.timeout(10000), ...options });
  };
  try {
    const deadline = Date.now() + 30000;
    let listening = false;
    while (Date.now() < deadline) {
      if (startupError) throw startupError;
      if (child.exitCode !== null) throw new Error(`Test server exited: ${logs}`);
      try { await request("/api/auth/csrf"); listening = true; break; }
      catch { await delay(150); }
    }
    assert.equal(listening, true, "local test server must start");
    await run({ request, origin });
  } catch (error) {
    // These server processes use only synthetic credentials.
    console.error(logs);
    throw error;
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await Promise.race([new Promise((resolve) => child.once("exit", resolve)), delay(5000, undefined, { ref: false })]);
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
  }
}

function redirected(response, origin, pathname) {
  assert.ok([302, 303, 307, 308].includes(response.status), `expected redirect, got ${response.status}`);
  assert.equal(new URL(response.headers.get("location"), origin).pathname, pathname);
  checks++;
}

async function main() {
  assert.ok(fs.existsSync(path.join(root, ".next/BUILD_ID")), "Run the production build before HTTP smoke tests");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, ".next/server/server-reference-manifest.json"), "utf8"));
  const serializedActions = JSON.stringify({ node: manifest.node, edge: manifest.edge });
  for (const name of ["getUserById", "getAccountByUserId", "currentUser", "linkAccountToUser", "authorizeOAuthSignIn", "createLinkIntent", "validateSessionToken", "createProjectOnce", "admitAiGeneration", "completeAiGeneration", "releaseAiGeneration", "enforceUserRate", "usageTransaction", "lockActiveOwner", "ownerWrite", "accountExport", "recordEvent", "createReadinessProbe", "saveCode"]) {
    assert.equal(serializedActions.includes(name), false, `${name} must not be a registered Server Action`);
    checks++;
  }
  for (const name of ["linkGoogleAccount", "linkGitHubAccount", "revokeAllSessions", "deleteMyAccount"]) {
    assert.equal(serializedActions.includes(name), true, `${name} must be available as an authenticated account action`);
    checks++;
  }
  assert.equal(serializedActions.includes("getPlaygroundPage"), true);
  checks++;

  await withServer(secret, async ({ request, origin }) => {
    const live = await request("/api/health/live"); assert.equal(live.status, 200); assert.deepEqual(await live.json(), { status: "ok" }); checks++;
    const ready = await request("/api/health/ready"); assert.equal(ready.status, 503); assert.deepEqual(await ready.json(), { status: "not_ready" }); assert.equal(ready.headers.get("cache-control"), "no-store"); checks++;
    assert.equal((await request("/api/health/live-private")).status, 401); checks++;
    for (const url of ["https://example.test/untrusted.png", "https://127.0.0.1:9/private.png"]) {
      const response = await request("/_next/image?url=" + encodeURIComponent(url) + "&w=64&q=75");
      assert.equal(response.status, 400, "untrusted remote image hosts must be rejected before fetching");
      checks++;
    }
    const landing = await request("/");
    assert.equal(landing.status, 200, "the landing page is public without starting authentication");
    const landingHtml = await landing.text();
    assert.match(landingHtml, /Less setup/); assert.match(landingHtml, /Continue with GitHub/); assert.match(landingHtml, /Continue with Google/);
    assert.match(landingHtml, /href="\/auth\/sign-in"/); assert.match(landingHtml, /id="main-content"/);
    assert.match(landingHtml, /href="\/privacy"/); assert.match(landingHtml, /href="\/terms"/);
    assert.equal(landing.headers.get("location"), null);
    checks++;
    const registration = await request("/auth/sign-up");
    assert.equal(registration.status, 200);
    const registrationHtml = await registration.text();
    assert.match(registrationHtml, /Sign up with Google/); assert.match(registrationHtml, /Sign up with GitHub/); checks++;
    for (const pathname of ["/dashboard", "/playground/alice-project", "/settings"]) {
      redirected(await request(pathname), origin, "/auth/sign-in");
    }
    for (const [pathname, options] of [
      ["/api/template/alice-project", {}],
      ["/api/account/export", {}],
      ["/api/account/link/github", { method: "POST", headers: { Origin: origin } }],
      ["/api/ai/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }],
      ["/api/auth-unrelated", {}],
    ]) {
      const response = await request(pathname, options);
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: "Unauthorized" });
      checks++;
    }
    const signIn = await request("/auth/sign-in");
    assert.equal(signIn.status, 200);
    const html = await signIn.text();
    assert.match(html, /Sign in with google/);
    assert.match(html, /Sign in with github/);
    assert.match(html, /href="\/privacy"/); assert.match(html, /href="\/terms"/);
    assert.doesNotMatch(html, /href="#"/);
    assert.equal(signIn.headers.get("cross-origin-opener-policy"), "same-origin");
    assert.equal(signIn.headers.get("cross-origin-embedder-policy"), "require-corp");
    assert.equal(signIn.headers.get("x-content-type-options"), "nosniff");
    assert.equal(signIn.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.match(signIn.headers.get("content-security-policy"), /frame-ancestors 'self'/);
    checks++;
    for (const pathname of ["/privacy", "/terms", "/help"]) {
      const page = await request(pathname); assert.equal(page.status, 200);
      const content = await page.text(); assert.match(content, /id="main-content"/); assert.match(content, /VibeCode Editor/);
      assert.doesNotMatch(content, /href="#"/); checks++;
    }
    const linkError = await request("/auth/sign-in?error=OAuthAccountNotLinked");
    assert.equal(linkError.status, 200);
    assert.match(await linkError.text(), /sign in with your original provider/i);
    checks++;
    const recovery = await request("/auth/sign-in?error=OAuthAccountNotLinked&provider=github");
    assert.equal(recovery.status, 200);
    const recoveryText = (await recovery.text()).replace(/<!--.*?-->/g, "");
    assert.match(recoveryText, /Continue with Google/);
    assert.match(recoveryText, /Connect GitHub/);
    assert.doesNotMatch(recoveryText, /Sign up with GitHub|Sign in with github|Create an account/);
    checks++;
    assert.equal(await (await request("/api/auth/session")).json(), null);
    checks++;
    const providers = await (await request("/api/auth/providers")).json();
    assert.deepEqual(Object.keys(providers).sort(), ["github", "google"]);
    checks++;
    const { encode } = await import("next-auth/jwt");
    const cookieName = "authjs.session-token";
    const token = await encode({ secret, salt: cookieName, maxAge: 60, token: { sub: "phase1-user", name: "Synthetic", role: "USER" } });
    // Edge can decode the cookie, but the server cannot validate this user
    // against the unreachable test database. Sign-in must remain reachable.
    const expiredSignIn = await request("/auth/sign-in", { headers: { Cookie: `${cookieName}=${token}` } });
    assert.equal(expiredSignIn.status, 200);
    assert.match(await expiredSignIn.text(), /Sign in with google/);
    checks++;
    assert.equal(await (await request("/api/auth/session", { headers: { Cookie: `${cookieName}=${token}` } })).json(), null);
    checks++;
    assert.equal((await request("/api/template/alice-project", { headers: { Cookie: `${cookieName}=${token}` } })).status, 401);
    checks++;
    const noIdentity = await encode({ secret, salt: cookieName, maxAge: 60, token: { name: "Synthetic" } });
    redirected(await request("/dashboard", { headers: { Cookie: `${cookieName}=${noIdentity}` } }), origin, "/auth/sign-in");
    redirected(await request("/dashboard", { headers: { Cookie: `${cookieName}=invalid-token` } }), origin, "/auth/sign-in");
  });

  // Exercise the advisory's actual missing-secret failure mode with patched Auth.js.
  await withServer("", async ({ request, origin }) => {
    assert.equal((await request("/api/health/live")).status, 200); assert.equal((await request("/api/health/ready")).status, 503); checks++;
    redirected(await request("/dashboard"), origin, "/auth/sign-in");
    const response = await request("/api/template/alice-project");
    assert.equal(response.status, 401);
    checks++;
  });
  console.log(`Passed ${checks} production HTTP/action-boundary checks using synthetic credentials only.`);
}

module.exports = { withServer };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
