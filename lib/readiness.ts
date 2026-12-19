import "server-only";
import { withDeadline } from "./deadline";

// A timed-out database call remains in flight until the driver settles. Probes
// reuse its bounded view instead of spawning overlapping connection attempts.
export function createReadinessProbe(check: () => Promise<boolean>, ttlMs = 5000, timeoutMs = 2000) {
  let value = false, validUntil = 0;
  let active: Promise<void> | null = null;
  let view: Promise<boolean> | null = null;
  return async () => {
    if (Date.now() < validUntil) return value;
    if (active) return view ?? false;
    active = Promise.resolve().then(check).then((result) => { value = result === true; validUntil = Date.now() + ttlMs; }, () => { value = false; validUntil = Date.now() + ttlMs; });
    const pending = active;
    view = withDeadline(pending.then(() => value), timeoutMs).catch(() => { value = false; validUntil = Date.now() + ttlMs; return false; });
    void pending.finally(() => { if (active === pending) { active = null; view = null; } });
    return view;
  };
}
