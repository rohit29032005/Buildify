const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const root = path.resolve(__dirname, "../..");

function createLoader(mocks = {}, env = {}, globals = {}) {
  const cache = new Map();
  function load(file) {
    const absolute = path.resolve(root, file);
    if (!absolute.startsWith(root + path.sep)) throw new Error("Module outside test workspace");
    if (absolute === path.join(root, "lib/db.ts")) throw new Error("Real database modules are forbidden in these tests");
    if (cache.has(absolute)) return cache.get(absolute).exports;
    const module = { exports: {} };
    cache.set(absolute, module);
    const output = ts.transpileModule(fs.readFileSync(absolute, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    vm.runInNewContext(output, {
      module, exports: module.exports,
      require(specifier) {
        if (Object.hasOwn(mocks, specifier)) return mocks[specifier];
        if (specifier === "server-only") return {};
        if (specifier.startsWith("node:") || ["zod", "zustand", "react", "react/jsx-runtime", "@auth/prisma-adapter"].includes(specifier)) return require(specifier);
        const base = specifier.startsWith("@/") ? path.join(root, specifier.slice(2)) :
          specifier.startsWith(".") ? path.resolve(path.dirname(absolute), specifier) : null;
        if (base) {
          const found = [base + ".ts", base + ".tsx", path.join(base, "index.ts"), path.join(base, "index.tsx")].find((candidate) => fs.existsSync(candidate));
          if (found) return load(path.relative(root, found));
        }
        throw new Error(`Unmocked import in ${file}: ${specifier}`);
      },
      console: { log() {}, error() {}, warn() {} },
      process: { env }, URL, Request, Response, Buffer, TextEncoder, TextDecoder,
      AbortSignal, AbortController, ReadableStream, WritableStream, structuredClone, setTimeout, clearTimeout,
      fetch: () => { throw new Error("Real network requests are forbidden in unit tests"); },
      ...globals,
    }, { filename: absolute });
    return module.exports;
  }
  return load;
}

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

module.exports = { createLoader, deferred, plain: (value) => JSON.parse(JSON.stringify(value)) };
