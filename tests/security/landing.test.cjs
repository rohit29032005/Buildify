const assert = require("node:assert/strict");
const test = require("node:test");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { createLoader } = require("./helpers.cjs");

test("only the exact homepage and existing public routes bypass sign-in", () => {
  const middleware = createLoader({
    "next-auth": { default: () => ({ auth: callback => callback }) },
    "next/server": { NextResponse: { next: () => null } },
    "./auth.config": { default: {} },
  })("middleware.ts").default;
  for (const route of ["/", "/privacy", "/terms", "/help", "/auth/sign-in", "/auth/sign-up"]) {
    assert.equal(middleware({ nextUrl: new URL("https://synthetic.invalid" + route) }), null);
  }
  for (const route of ["/dashboard", "/settings", "/playground/private-project", "/help/private"]) {
    const response = middleware({ nextUrl: new URL("https://synthetic.invalid" + route) });
    assert.equal(new URL(response.headers.get("location")).pathname, "/auth/sign-in");
  }
  for (const route of ["/api/template/private-project", "/api/ai/generate", "/api/account/export"]) {
    assert.equal(middleware({ nextUrl: new URL("https://synthetic.invalid" + route) }).status, 401);
  }
});

test("Google and GitHub start only on an explicit action and return to the dashboard", async () => {
  const calls = [];
  const writes = [];
  const actions = createLoader({
    "@/auth": { signIn: async (...args) => calls.push(args) },
    "next/headers": { cookies: async () => ({ set: (...args) => writes.push(args) }) },
  })("modules/auth/actions/sign-in.ts");
  assert.equal(calls.length, 0);
  await actions.handleGoogleSignIn();
  await actions.handleGithubSignIn();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [["google", { redirectTo: "/dashboard" }], ["github", { redirectTo: "/dashboard" }]]);
  assert.equal(writes.length, 4);
  assert.ok(writes.every(([,value,opts]) => value === "" && opts.maxAge === 0));
});

test("the public landing renders both sign-in choices without invoking either provider", () => {
  const called = [];
  const h = React.createElement;
  const Landing = createLoader({
    "next/image": { default: ({ priority, ...props }) => h("img", props) },
    "next/link": { default: ({ children, ...props }) => h("a", props, children) },
    "lucide-react": new Proxy({}, { get: () => () => null }),
    "@/components/ui/button": { Button: ({ asChild, children, variant, size, ...props }) => asChild ? React.cloneElement(children, props) : h("button", props, children) },
    "@/components/ui/theme-toggle": { ThemeToggle: () => h("button", { "aria-label": "Switch theme" }) },
    "@/modules/auth/actions/sign-in": { handleGoogleSignIn: () => called.push("google"), handleGithubSignIn: () => called.push("github") },
  })("modules/home/landing-page.tsx").default;
  const html = renderToStaticMarkup(h(Landing));
  assert.match(html, /<h1[^>]*>Less setup/);
  assert.match(html, /Continue with Google/); assert.match(html, /Continue with GitHub/);
  assert.match(html, /href="\/auth\/sign-in"/);
  assert.match(html, /href="\/auth\/sign-up"/);
  assert.match(html, /href="\/privacy"/); assert.match(html, /href="\/terms"/);
  assert.match(html, /3D graphics by/); assert.match(html, /href="https:\/\/icons8\.com\/"/);
  assert.match(html, /id="main-content"/);
  assert.doesNotMatch(html, /<iframe|webcontainer-api|integrate\.api\.nvidia/);
  assert.deepEqual(called, []);
});
