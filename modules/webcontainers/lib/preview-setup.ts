import type { WebContainer, WebContainerProcess } from "@webcontainer/api";
import { withDeadline } from "@/lib/deadline";

interface Options {
  instance: WebContainer;
  mount: () => Promise<void>;
  onStep: (step: number) => void;
  onReady: (url: string) => void;
  onOutput: (text: string) => void;
  onError: (message: string) => void;
  installTimeoutMs?: number;
  startTimeoutMs?: number;
}

export function startPreviewSetup(options: Options) {
  let disposed = false;
  let ready = false;
  let unsubscribe: (() => void) | undefined;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  const streams = new AbortController();
  const processes = new Set<WebContainerProcess>();
  const stop = () => {
    clearTimeout(readyTimer);
    try { unsubscribe?.(); } catch { /* The runtime may already be torn down. */ }
    unsubscribe = undefined;
    streams.abort();
    for (const process of processes) { try { process.kill(); } catch { /* Already stopped. */ } }
    processes.clear();
  };
  const fail = (message: string) => { if (!disposed) { options.onError(message); disposed = true; stop(); } };
  async function spawn(args: string[]) {
    const pending = options.instance.spawn("npm", args);
    void pending.then((process) => { if (disposed) process.kill(); }).catch(() => {});
    const process = await withDeadline(pending, 20_000, streams.signal);
    if (disposed) { process.kill(); return null; }
    processes.add(process);
    void process.output.pipeTo(new WritableStream<string>({ write(text) { if (!disposed) options.onOutput(text); } }), { signal: streams.signal })
      .catch(() => { if (!disposed) fail("Preview output stopped unexpectedly. Restart the preview."); });
    return process;
  }
  const finished = (async () => {
    try {
      options.onStep(1);
      await withDeadline(options.mount(), 20_000, streams.signal);
      if (disposed) return;
      options.onStep(2);
      const install = await spawn(["install"]);
      if (!install) return;
      const exit = await withDeadline(install.exit, options.installTimeoutMs ?? 180_000, streams.signal);
      processes.delete(install);
      if (disposed) return;
      if (exit !== 0) throw new Error("Dependency installation failed. Check the terminal and restart the preview.");
      options.onStep(3);
      unsubscribe = options.instance.on("server-ready", (_port, url) => {
        if (!disposed) { ready = true; clearTimeout(readyTimer); options.onReady(url); }
      });
      readyTimer = setTimeout(() => fail("The development server did not become ready. Check the terminal and restart the preview."), options.startTimeoutMs ?? 60_000);
      const server = await spawn(["run", "start"]);
      if (!server) return;
      void server.exit.then(() => { if (!disposed) fail(ready ? "The development server stopped. Restart the preview." : "The development server could not start. Check the terminal."); })
        .catch(() => fail("The development server stopped unexpectedly. Restart the preview."));
    } catch (error) {
      fail(error instanceof Error && error.name !== "DeadlineError" ? error.message : "Preview setup timed out. Restart the preview to try again.");
    }
  })();
  return { finished, dispose() { disposed = true; stop(); } };
}
