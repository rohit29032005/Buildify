const assert = require("node:assert/strict"), test = require("node:test"), React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { createLoader } = require("./helpers.cjs");

function form(mode, error, props = {}) {
  const h = React.createElement;
  const primitive = tag => ({ children, ...props }) => h(tag, props, children);
  const Form = createLoader({
    "next/link": { default: primitive("a") },
    "@/components/ui/button": { Button: primitive("button") },
    "@/components/ui/card": Object.fromEntries(["Card", "CardContent", "CardDescription", "CardFooter", "CardHeader", "CardTitle"].map(name => [name, primitive("div")])),
    "lucide-react": { Chrome: () => null, Github: () => null },
    "../actions/sign-in": { handleGoogleSignIn() {}, handleGithubSignIn() {}, recoverWithGoogle() {}, recoverWithGitHub() {} },
  })("modules/auth/components/sign-in-form-client.tsx").default;
  return renderToStaticMarkup(h(Form, { mode, error, ...props }));
}

test("sign-up clearly offers both supported providers and a return to sign-in", () => {
  const html = form("sign-up");
  assert.match(html, /<h1>Create your Buildify account<\/h1>/);
  assert.match(html, /Sign up with Google/); assert.match(html, /Sign up with GitHub/);
  assert.match(html, /href="\/auth\/sign-in"/); assert.match(html, /href="\/privacy"/); assert.match(html, /href="\/terms"/);
  assert.doesNotMatch(html, /type="password"/);
});

test("sign-in preserves its provider actions and makes registration discoverable", () => {
  const html = form("sign-in");
  assert.match(html, /<h1>Sign In<\/h1>/); assert.match(html, /Sign in with google/); assert.match(html, /Sign in with github/);
  assert.match(html, /href="\/auth\/sign-up"/); assert.match(html, /Create an account/);
});

test("an unrecognized collision provides existing-account guidance without another sign-up loop", () => {
  const html = form("sign-up", "OAuthAccountNotLinked");
  assert.match(html, /Use your existing account/);
  assert.match(html, /Sign in with your original provider/);
  assert.doesNotMatch(html, /Sign up with|Create an account/);
});

test("GitHub sign-up with a Google email guides the user through Google once, and vice versa", () => {
  for (const [provider, target, original] of [["github", "GitHub", "Google"], ["google", "Google", "GitHub"]]) {
    const recovery = form("sign-in", "OAuthAccountNotLinked", { provider });
    assert.match(recovery, new RegExp("Continue with " + original));
    assert.match(recovery, new RegExp("Connect " + target));
    assert.doesNotMatch(recovery, new RegExp("Continue with " + target + "|Create an account|Sign up with|/api/account/link"));
    assert.match(form("sign-in", "OAuthAccountNotLinked", { provider, retry: true }), /role="alert"/);
    const signedIn = form("sign-in", "OAuthAccountNotLinked", { provider, signedIn: true });
    assert.match(signedIn, /href="\/settings#connected-accounts"/);
    assert.doesNotMatch(signedIn, /<form/);
    assert.doesNotMatch(form("sign-in", undefined, { provider }), /Use your existing account/);
  }
});

test("recovery actions only return to connection settings and cannot supply link authorization", async () => {
  const calls = [], writes = [];
  const actions = createLoader({
    "@/auth": { signIn: async (...args) => calls.push(args) },
    "next/headers": { cookies: async () => ({ set: (...args) => writes.push(args) }) },
  }, { AUTH_URL: "https://buildify.test" })("modules/auth/actions/sign-in.ts");
  await actions.recoverWithGoogle("https://other.test/");
  await actions.recoverWithGitHub();
  assert.equal(calls[0][0], "google");
  assert.equal(calls[0][1].redirectTo, "/settings?connect=github#connected-accounts");
  assert.equal(calls[0][2].prompt, "select_account");
  assert.equal(calls[1][0], "github");
  assert.equal(calls[1][1].redirectTo, "/settings?connect=google#connected-accounts");
  for (const [name, value, options] of writes) {
    assert.ok(options.httpOnly && options.secure && options.sameSite === "lax");
    assert.equal(options.path, "/api/auth/callback/" + name.split(".").at(-1));
    if (name.startsWith("vibecode.link.")) assert.equal(options.maxAge, 0);
    else assert.equal(value, "existing");
  }
});

test("sign-up allows an anonymous user and sends an authenticated user to their dashboard", async () => {
  let session = null;
  const page = createLoader({
    "@/auth": { auth: async () => session },
    "@/modules/auth/components/sign-in-form-client": { default: () => null },
    "next/navigation": { redirect: target => { throw Error("redirect:" + target); } },
  })("app/(auth)/auth/sign-up/page.tsx").default;
  assert.ok(await page({ searchParams: Promise.resolve({}) }));
  session = { user: { id: "synthetic-owner" } };
  await assert.rejects(() => page({ searchParams: Promise.resolve({}) }), /redirect:\/dashboard/);
});
