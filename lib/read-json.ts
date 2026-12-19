import { withDeadline, DeadlineError } from "./deadline";

export class JsonReadError extends Error {
  constructor(public kind: "too-large" | "invalid" | "timeout") { super("The JSON body could not be read."); }
}

export async function readJsonBounded(source: Request | Response, maxBytes: number, timeoutMs = 15_000): Promise<unknown> {
  const length = source.headers.get("content-length");
  if (length && Number(length) > maxBytes) {
    void source.body?.cancel().catch(() => {});
    throw new JsonReadError("too-large");
  }
  if (!source.body) throw new JsonReadError("invalid");
  const reader = source.body.getReader();
  const deadline = Date.now() + timeoutMs;
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { value, done } = await withDeadline(reader.read(), Math.max(1, deadline - Date.now()));
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new JsonReadError("too-large");
      chunks.push(value);
    }
    const contents = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) { contents.set(chunk, offset); offset += chunk.byteLength; }
    try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(contents)); }
    catch { throw new JsonReadError("invalid"); }
  } catch (error) {
    void reader.cancel().catch(() => {});
    if (error instanceof DeadlineError) throw new JsonReadError("timeout");
    if (error instanceof JsonReadError) throw error;
    throw new JsonReadError("invalid");
  } finally { reader.releaseLock(); }
}
