// Pure, offline validation. Return fixed issue codes, never configuration values.
function runtimeConfiguration(env = process.env) {
  const errors = [], warnings = [];
  const uri = env.DATABASE_URL;
  if (!uri || !/^mongodb(?:\+srv)?:\/\/[^/\s]+\/[^?\s/]+(?:\?|$)/.test(uri)) errors.push("DATABASE_URL_INVALID");
  const secret = env.AUTH_SECRET || env.NEXTAUTH_SECRET;
  if (typeof secret !== "string" || secret.length < 32) errors.push("AUTH_SECRET_MISSING_OR_WEAK");
  if (env.AUTH_SECRET && env.NEXTAUTH_SECRET && env.AUTH_SECRET !== env.NEXTAUTH_SECRET) warnings.push("AUTH_SECRETS_DIFFER");
  try {
    let origin = env.AUTH_URL || env.NEXTAUTH_URL;
    if (!origin && env.VERCEL === "1" && /^[a-zA-Z0-9.-]+$/.test(env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL || "")) {
      origin = "https://" + (env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL);
      warnings.push("AUTH_ORIGIN_INFERRED_FROM_VERCEL");
    }
    const url = new URL(origin || "");
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) || url.username || url.password || url.search || url.hash || url.pathname !== "/") throw Error();
  } catch { errors.push("AUTH_ORIGIN_INVALID"); }
  for (const provider of ["GOOGLE", "GITHUB"]) if (!env["AUTH_" + provider + "_ID"] || !env["AUTH_" + provider + "_SECRET"]) errors.push(provider + "_OAUTH_INCOMPLETE");
  for (const [name, maximum] of Object.entries({ AI_MAX_REQUESTS_PER_USER_PER_DAY: 2000, AI_MAX_REQUESTS_PER_DAY: 10000, AI_MAX_CONCURRENT_REQUESTS: 10, AI_MAX_COMPLETION_TOKENS: 12000, MAX_PROJECTS_PER_USER: 5000, MAX_TOTAL_PROJECTS: 50000, MAX_NEW_PROJECTS_PER_DAY: 50000 })) {
    const value = env[name];
    if (value !== undefined && value !== "" && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1 || Number(value) > maximum)) errors.push(name + "_INVALID");
  }
  if (!env.SITE_OPERATOR_NAME || !env.SITE_CONTACT_EMAIL) warnings.push("PUBLIC_CONTACT_UNCONFIRMED");
  if (env.AI_GENERATION_ENABLED !== "false" && !env.NVIDIA_API_KEY?.trim()) warnings.push("AI_PROVIDER_UNAVAILABLE");
  if (env.AI_GENERATION_ENABLED !== "false" && env.NVIDIA_API_KEY?.trim() && !env.NVIDIA_API_KEY.trim().startsWith("nvapi-")) errors.push("NVIDIA_API_KEY_INVALID");
  const model = env.NVIDIA_MODEL?.trim();
  if (env.AI_GENERATION_ENABLED !== "false" && !model) warnings.push("AI_MODEL_REQUIRES_PROVIDER_VERIFICATION");
  if (model && (model.length > 200 || !/^[a-z0-9_-]+\/[a-z0-9_.:-]+$/i.test(model))) errors.push("NVIDIA_MODEL_INVALID");
  return { errors, warnings };
}
module.exports = { runtimeConfiguration };
