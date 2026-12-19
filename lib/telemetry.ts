// Fixed event names and a closed field set deliberately exclude exception
// messages, request headers/URLs, identities, project code and configuration.
export type OperationalEvent = "server_started" | "request_error" | "auth_error" | "save_failed" | "save_conflict" | "ai_failed" | "ai_limited" | "export_incomplete" | "account_deleted" | "account_delete_failed" | "readiness_failed";
const events = new Set<OperationalEvent>(["server_started", "request_error", "auth_error", "save_failed", "save_conflict", "ai_failed", "ai_limited", "export_incomplete", "account_deleted", "account_delete_failed", "readiness_failed"]);
const components = new Set(["auth", "dashboard", "playground", "ai", "export", "settings", "health", "server", "other"]);
const methods = new Set(["GET", "POST", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"]);
const windows = new Map<string, { start: number; emitted: number; suppressed: number }>();

export function recordEvent(event: OperationalEvent, fields: { component?: string; method?: string; durationMs?: number } = {}) {
  if (!events.has(event)) return;
  const now = Date.now();
  let window = windows.get(event);
  let suppressed = 0;
  if (!window || now - window.start >= 60_000) {
    suppressed = window?.suppressed ?? 0;
    window = { start: now, emitted: 0, suppressed: 0 }; windows.set(event, window);
  }
  if (window.emitted >= 30) { window.suppressed++; return; }
  window.emitted++;
  const entry = { kind: "vibecode_operation", event, time: new Date(now).toISOString(),
    component: components.has(fields.component ?? "") ? fields.component : "other",
    ...(methods.has(fields.method ?? "") ? { method: fields.method } : {}),
    ...(Number.isFinite(fields.durationMs) ? { durationMs: Math.min(180_000, Math.max(0, Math.round(fields.durationMs!))) } : {}),
    ...(suppressed ? { suppressedInPreviousWindow: suppressed } : {}),
  };
  try { console.info(JSON.stringify(entry)); } catch { /* Monitoring must never break a request. */ }
}

export function routeComponent(route: string) {
  if (route === "/api/ai/generate") return "ai";
  if (route === "/api/account/export") return "export";
  if (route === "/settings") return "settings";
  if (route === "/dashboard") return "dashboard";
  if (route === "/playground/[id]" || route === "/api/template/[id]") return "playground";
  if (route === "/api/auth/[...nextauth]" || route === "/auth/sign-in") return "auth";
  return "other";
}
