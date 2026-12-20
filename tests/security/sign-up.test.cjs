const assert = require("node:assert/strict"), test = require("node:test"), React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { createLoader } = require("./helpers.cjs");

function form(mode, error) {
  const h = React.createElement;
  const primitive = tag => ({ children, ...props }) => h(tag, props, children);
  const Form = createLoader({
    "next/link": { default: primitive("a") },
    "@/components/ui/button": { Button: primitive("button") },
    "@/components/ui/card": Object.fromEntries(["Card", "CardContent", "CardDescription", "CardFooter", "CardHeader", "CardTitle"].map(name => [name, primitive("div")])),
    "lucide-react": { Chrome: () => null, Github: () => null },
    "../actions/sign-in": { handleGoogleSignIn() {}, handleGithubSignIn() {} },
  })("modules/auth/components/sign-in-form-client.tsx").default;
  return renderToStaticMarkup(h(Form, { mode, error }));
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

test("registration cannot conceal a provider-linking error", () => {
  assert.match(form("sign-up", "OAuthAccountNotLinked"), /role="alert"/);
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
