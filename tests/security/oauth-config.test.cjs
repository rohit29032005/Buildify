const assert = require("node:assert/strict");
const test = require("node:test");
const { createLoader } = require("./helpers.cjs");

function providerSettings(env) {
  const config = createLoader({
    "next-auth/providers/github": { default: options => ({ id: "github", options }) },
    "next-auth/providers/google": { default: options => ({ id: "google", options }) },
  }, env)("auth.config.ts").default;
  return Object.fromEntries(Array.from(config.providers, provider => [provider.id, {
    clientId: provider.options.clientId,
    clientSecret: provider.options.clientSecret,
  }]));
}

test("provider credentials copied with surrounding whitespace produce clean OAuth settings", () => {
  const settings = providerSettings({
    AUTH_GITHUB_ID: " \tGitHub-client-id\r\n",
    AUTH_GITHUB_SECRET: " \nSYNTHETIC-GitHub-secret\t ",
    AUTH_GOOGLE_ID: "\nGoogle-client-id ",
    AUTH_GOOGLE_SECRET: "\tSYNTHETIC-Google-secret\r\n",
  });
  assert.deepEqual(settings, {
    github: { clientId: "GitHub-client-id", clientSecret: "SYNTHETIC-GitHub-secret" },
    google: { clientId: "Google-client-id", clientSecret: "SYNTHETIC-Google-secret" },
  });
});

test("normal provider credentials remain exact and missing settings are not invented", () => {
  const settings = providerSettings({ AUTH_GITHUB_ID: "GitHub-client-id", AUTH_GITHUB_SECRET: "SYNTHETIC-MixedCase_Secret-123" });
  assert.deepEqual(settings.github, { clientId: "GitHub-client-id", clientSecret: "SYNTHETIC-MixedCase_Secret-123" });
  assert.deepEqual(settings.google, { clientId: undefined, clientSecret: undefined });
});
