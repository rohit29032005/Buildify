interface Runtime { teardown: () => void; }

// Hold the slot until an in-progress boot has completed and its old runtime has
// been torn down. Switching projects cannot overlap boots or reuse old files.
export function createExclusiveRuntime<T extends Runtime>(boot: () => Promise<T>) {
  let tail: Promise<void> = Promise.resolve();
  return (ready: (runtime: T) => void, failed: (error: unknown) => void) => {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    const previous = tail;
    tail = previous.catch(() => {}).then(() => released);
    let cancelled = false;
    let started = false;
    let runtime: T | null = null;
    void previous.catch(() => {}).then(async () => {
      if (cancelled) { release(); return; }
      started = true;
      try {
        runtime = await boot();
        if (cancelled) { runtime.teardown(); runtime = null; release(); }
        else ready(runtime);
      } catch (error) { release(); if (!cancelled) failed(error); }
    });
    return () => {
      cancelled = true;
      if (runtime) { runtime.teardown(); runtime = null; release(); }
      else if (!started) release();
    };
  };
}
