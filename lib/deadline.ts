export class DeadlineError extends Error {
  constructor() { super("The request timed out. Please try again."); this.name = "DeadlineError"; }
}

// A Server Action cannot be cancelled by a browser. A timed-out write may still
// finish; callers must retain their draft and use revision checks when retrying.
export async function withDeadline<T>(operation: PromiseLike<T>, milliseconds = 20_000, signal?: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new DeadlineError()), milliseconds);
      onAbort = () => reject(new Error("The request was cancelled."));
      if (signal?.aborted) onAbort();
      else signal?.addEventListener("abort", onAbort, { once: true });
    })]);
  } finally { clearTimeout(timer); if (onAbort) signal?.removeEventListener("abort", onAbort); }
}
