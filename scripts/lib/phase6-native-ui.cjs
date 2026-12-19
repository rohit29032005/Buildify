// Actual compiled application/Monaco/WebContainer smoke. The only code shared
// with runtime/CDN providers is the synthetic project created by this harness.
const fs = require("node:fs/promises"), path = require("node:path"), os = require("node:os"), assert = require("node:assert/strict");
const { spawn } = require("node:child_process"), { setTimeout: delay } = require("node:timers/promises");
const { browserBinary, connect } = require("../phase3-browser-smoke.cjs");
module.exports = async function nativeUI(origin, cookie) {
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "vibecode-phase6-browser-")); let child, browser, page;
  try {
    child = spawn(await browserBinary(), ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking", "--disable-extensions", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1", "--user-data-dir=" + profile, "about:blank"], { windowsHide: true, stdio: "ignore" });
    let launchError; child.once("error", () => { launchError = Error("Could not start isolated browser"); }); let port;
    for (let i = 0; i < 150; i++) { if (launchError) throw launchError; try { port = Number((await fs.readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; } catch { await delay(100); } }
    assert.ok(port, "Isolated browser must start");
    const info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); browser = await connect(info.webSocketDebuggerUrl);
    const created = await browser.send("Target.createTarget", { url: "about:blank" });
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(item => item.id === created.targetId); page = await connect(target.webSocketDebuggerUrl);
    await page.send("Network.enable");
    const split = cookie.indexOf("="); await page.send("Network.setCookie", { url: origin, name: cookie.slice(0, split), value: cookie.slice(split + 1), httpOnly: true, sameSite: "Lax" });
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await page.send("Page.navigate", { url: origin + "/playground/project-native-ui" });
    const evaluate = async expression => (await page.send("Runtime.evaluate", { expression, returnByValue: true })).result?.value;
    const until = async (predicate, timeout) => { const end = Date.now() + timeout; while (Date.now() < end) { if (await predicate()) return true; await delay(250); } return false; };
    const editor = await until(() => evaluate("Boolean(document.querySelector('.monaco-editor textarea'))"), 45000);
    const isolated = await evaluate("Boolean(window.crossOriginIsolated)");
    let preview = false, previewFailure = false;
    if (editor) await until(async () => {
      preview = await evaluate("Boolean(document.querySelector('iframe[title=\"WebContainer Preview\"]')?.src)");
      previewFailure = await evaluate("/could not be started|initialization timed out|Dependency installation failed|development server could not start|Preview setup timed out/.test(document.body.textContent)");
      return preview || previewFailure;
    }, 90000);
    const paused = editor && await evaluate("(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent==='Pause preview');if(!b)return false;b.click();return true})()");
    const pauseState = paused && await until(() => evaluate("document.body.textContent.includes('Preview is paused')"), 5000);
    if (editor) await evaluate("(()=>{document.querySelector('button[aria-label=\"Back to dashboard\"]')?.click();return true})()");
    const navigation = editor && await until(() => evaluate("location.pathname==='/dashboard'&&document.body.textContent.includes('Your playgrounds')"), 10000);
    return { browser: info.Browser, editorMounted: Boolean(editor), crossOriginIsolated: Boolean(isolated), previewReady: Boolean(preview), pauseControl: Boolean(pauseState), navigationAfterEditorUnmount: Boolean(navigation), status: editor && isolated && preview && pauseState && navigation ? "passed" : "incomplete", note: "Real local application and public runtime/CDN services; synthetic project only. Provider/network failure is not a verified preview pass." };
  } finally {
    page?.close(); if (browser) { await browser.send("Browser.close").catch(() => {}); browser.close(); }
    if (child && child.exitCode === null && child.signalCode === null) { await Promise.race([new Promise(resolve => child.once("exit", resolve)), delay(5000)]); if (child.exitCode === null && child.signalCode === null) child.kill(); }
    const resolved = path.resolve(profile), temporary = path.resolve(os.tmpdir()); assert.equal(path.dirname(resolved).toLowerCase(), temporary.toLowerCase()); assert.ok(path.basename(resolved).startsWith("vibecode-phase6-browser-"));
    for (let i = 0; i < 100; i++) { try { await fs.rm(resolved, { recursive: true, force: true }); break; } catch { if (i === 99) throw Error("Temporary browser profile cleanup failed"); await delay(100); } }
  }
};
