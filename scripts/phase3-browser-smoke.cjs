// Exercises real IndexedDB in an isolated headless Chromium profile. No login,
// application database, provider, installed browser profile, or paid API is used.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");

async function browserBinary() {
  const candidates = [process.env.TEST_BROWSER_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "/usr/bin/google-chrome-stable", "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);
  for (const candidate of candidates) { try { await fs.access(candidate); return candidate; } catch {} }
  throw new Error("Set TEST_BROWSER_PATH to a Chromium executable for this isolated browser check.");
}
async function bundle() {
  const modules = {};
  for (const name of ["modules/playground/lib/project-tree", "modules/playground/lib/draft-storage", "modules/playground/lib/draft-journal"]) {
    modules[name] = ts.transpileModule(await fs.readFile(path.join(root, name + ".ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  }
  return `const modules=${JSON.stringify(modules)},cache={};
  function load(name){if(cache[name])return cache[name].exports;const module={exports:{}};cache[name]=module;
  new Function('module','exports','require',modules[name])(module,module.exports,(specifier)=>load(specifier.startsWith('@/')?specifier.slice(2):name.slice(0,name.lastIndexOf('/')+1)+specifier.slice(2)));return module.exports;}`;
}
const checks = String.raw`
window.result = (async()=>{
  const {browserDraftStorage:storage,draftScope}=load('modules/playground/lib/draft-storage');
  const {createDraftJournal}=load('modules/playground/lib/draft-journal');
  const tree=(text)=>({folderName:'Root',items:[{filename:'index',fileExtension:'js',content:text}]});
  const draft=(id,ownerId='alice',projectId='A')=>({id,ownerId,projectId,scope:draftScope(ownerId,projectId),tree:tree(id),baseRevision:null,updatedAt:Date.now()});
  let count=0; const check=(condition,message)=>{if(!condition)throw Error(message);count++};
  const rejects=async(task)=>{try{await task();return false}catch{return true}};
  if(location.search==='?reload'){
    const records=await storage.list('alice','A');
    check(records.some(d=>d.id==='persisted'&&d.tree.items[0].content==='latest'),'draft survives a new document');
    check((await storage.list('bob','A')).some(d=>d.id==='bob'),'other owner retained');
    await storage.remove('persisted','alice','A');
    check(!(await storage.list('alice','A')).some(d=>d.id==='persisted'),'transactional removal survives reconnect');
    return {count,phase:'reloaded'};
  }
  await storage.put(draft('bob','bob'));
  await storage.put(draft('alice'));
  check((await storage.list('alice','A')).map(d=>d.id).join(',')==='alice','owner scope');
  await storage.remove('bob','alice','A');
  check((await storage.list('bob','A')).length===1,'foreign removal denied');
  check(await rejects(()=>storage.put(draft('bob','alice'))),'foreign overwrite denied');
  await storage.put(draft('other-project','alice','B'));
  check((await storage.list('alice','A')).length===1,'project scope');
  let error=null;
  const journal=createDraftJournal({id:'persisted',ownerId:'alice',projectId:'A',storage,onError:m=>error=m});
  journal.stage(tree('old'),null);journal.stage(tree('latest'),null);journal.dispose();await journal.flush();
  check((await storage.list('alice','A')).find(d=>d.id==='persisted').tree.items[0].content==='latest','unmounted journal committed latest');
  for(let i=0;i<16;i++)await storage.put(draft('bounded-'+i,'alice','bounded'));
  check(await rejects(()=>storage.put(draft('overflow','alice','bounded'))),'bounded copies reject overflow');
  check((await storage.list('alice','bounded')).length===16,'existing copies never evicted');
  check(await rejects(()=>storage.put({...draft('invalid'),tree:{folderName:'Root',items:[{filename:'../bad',fileExtension:'js',content:''}]}})),'invalid draft rejected');
  check(error===null,'no late callback');
  return {count,phase:'initial'};
})().catch(error=>({error:error.message}));`;

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url); let next = 0; const pending = new Map();
    socket.addEventListener("open", () => resolve({
      async send(method, params = {}) {
        const id = ++next;
        return new Promise((yes, no) => {
          const timer = setTimeout(() => { pending.delete(id); no(new Error("Browser protocol timed out.")); }, 15_000);
          pending.set(id, { yes, no, timer }); socket.send(JSON.stringify({ id, method, params }));
        });
      }, close: () => socket.close(),
    }));
    socket.addEventListener("error", () => reject(new Error("Could not connect to isolated browser.")));
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)), call = pending.get(message.id);
      if (call) { clearTimeout(call.timer); pending.delete(message.id); message.error ? call.no(new Error(message.error.message)) : call.yes(message.result); }
    });
    socket.addEventListener("close", () => { for (const call of pending.values()) { clearTimeout(call.timer); call.no(new Error("Isolated browser closed.")); } pending.clear(); });
  });
}

async function runBrowserChecks(source, { reload = true, label = "IndexedDB/reload", css = "", viewport, drive } = {}) {
  new (require("node:vm").Script)(source);
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + css + '</style></head><body><script>window.onerror=(message)=>{window.result=Promise.resolve({error:String(message)})}</script><script>' + source + '</script></body></html>';
  const server = http.createServer((_req, response) => { response.setHeader("Content-Type", "text/html"); response.end(html); });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "vibecode-browser-test-"));
  let child, browser, page;
  try {
    child = spawn(await browserBinary(), ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking", "--disable-extensions", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1", "--user-data-dir=" + profile, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let startupDetails = "";
    child.stderr.on("data", chunk => { startupDetails = (startupDetails + chunk.toString()).slice(-4000); });
    let launchError; child.on("error", () => { launchError = new Error("Could not launch isolated browser."); });
    let port;
    for (let attempt = 0; attempt < 150; attempt++) {
      if (launchError) throw launchError;
      try { port = Number((await fs.readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; } catch {
        if (child.exitCode !== null || child.signalCode !== null) throw new Error("Isolated test browser exited before startup: " + startupDetails);
        await delay(100);
      }
    }
    assert.ok(port, "isolated browser must start: " + startupDetails);
    const browserInfo = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json();
    browser = await connect(browserInfo.webSocketDebuggerUrl);
    const created = await browser.send("Target.createTarget", { url: viewport ? "about:blank" : origin });
    const target = (await (await fetch("http://127.0.0.1:" + port + "/json/list")).json()).find((target) => target.id === created.targetId);
    page = await connect(target.webSocketDebuggerUrl);
    if (viewport) {
      await page.send("Emulation.setDeviceMetricsOverride", { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: false });
      await page.send("Page.navigate", { url: origin });
    }
    if (drive) await drive(page);
    const result = async () => {
      for (let attempt = 0; attempt < 100; attempt++) {
        const data = await page.send("Runtime.evaluate", { expression: "window.result", awaitPromise: true, returnByValue: true });
        if (data.result?.value) { assert.equal(data.result.value.error, undefined, data.result.value.error); return data.result.value; }
        await delay(50);
      }
      const state = await page.send("Runtime.evaluate", { expression: "JSON.stringify({url:location.href,ready:document.readyState})", returnByValue: true });
      throw new Error("Browser checks did not complete: " + state.result?.value);
    };
    const first = await result();
    let second = { count: 0 };
    if (reload) {
      await page.send("Page.navigate", { url: origin + "/?reload" });
      await delay(200);
      second = await result();
      assert.equal(first.phase, "initial"); assert.equal(second.phase, "reloaded");
    }
    console.log("Passed " + (first.count + second.count) + " real browser " + label + " checks in an isolated profile.");
  } finally {
    page?.close();
    if (browser) { await browser.send("Browser.close").catch(() => {}); browser.close(); }
    if (child && child.exitCode === null && child.signalCode === null) {
      for (let attempt = 0; attempt < 80 && child.exitCode === null && child.signalCode === null; attempt++) await delay(100);
      if (child.exitCode === null && child.signalCode === null) child.kill();
    }
    await new Promise((resolve) => server.close(resolve));
    const absolute = path.resolve(profile);
    if (absolute.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(absolute).startsWith("vibecode-browser-test-")) {
      for (let attempt = 0; attempt < 100; attempt++) {
        try { await fs.rm(absolute, { recursive: true, force: true }); break; } catch { if (attempt === 99) throw new Error("Isolated browser profile cleanup failed: " + absolute); await delay(100); }
      }
    }
  }
}
module.exports = { runBrowserChecks, browserBinary, connect };
if (require.main === module) bundle().then((source) => runBrowserChecks(source + checks)).catch((error) => { console.error(error.message); process.exitCode = 1; });
