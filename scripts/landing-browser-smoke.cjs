// Compiled public app, isolated browser profile, synthetic auth and unreachable
// synthetic database. No real OAuth, provider calls or existing browser data.
const assert = require("node:assert/strict"), fs = require("node:fs/promises"), path = require("node:path"), os = require("node:os");
const { spawn } = require("node:child_process"), { setTimeout: delay } = require("node:timers/promises");
const { withServer } = require("./phase1-http-smoke.cjs");
const { browserBinary, connect } = require("./phase3-browser-smoke.cjs");
let count = 0;
async function main() {
  await withServer("landing-synthetic-secret-never-for-production", async ({ origin }) => {
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), "buildify-landing-test-"));
    let child, browser, page;
    try {
      child = spawn(await browserBinary(), ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-background-networking", "--disable-extensions", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1", "--user-data-dir=" + profile, "about:blank"], { windowsHide: true, stdio: "ignore" });
      let launchError; child.once("error", error => { launchError = error; }); let port;
      for (let i = 0; i < 150; i++) { if (launchError) throw launchError; try { port = Number((await fs.readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; } catch { await delay(100); } }
      assert.ok(port, "isolated landing browser starts");
      const info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); browser = await connect(info.webSocketDebuggerUrl);
      const created = await browser.send("Target.createTarget", { url: "about:blank" });
      const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(item => item.id === created.targetId); page = await connect(target.webSocketDebuggerUrl);
      await page.send("Page.enable");
      await page.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.landingErrors=[];window.addEventListener('error',e=>window.landingErrors.push(e.message));const originalError=console.error;console.error=(...args)=>{window.landingErrors.push(args.map(String).join(' '));originalError(...args)}" });
      const evaluate = async expression => (await page.send("Runtime.evaluate", { expression, returnByValue: true })).result?.value;
      const until = async (expression, label) => { for (let i = 0; i < 150; i++) { if (await evaluate(expression)) return; await delay(50); } throw Error(label); };
      for (const width of [320, 375, 1440]) {
        await page.send("Emulation.setDeviceMetricsOverride", { width, height: 960, deviceScaleFactor: 1, mobile: false });
        await page.send("Page.navigate", { url: origin + "/?viewport=" + width });
        await until("Boolean(document.querySelector('button[aria-label^=\"Switch to\"]')) && document.querySelector('h1')?.textContent.includes('Less setup')", "landing and theme control hydrate");
        const artwork = "[...document.querySelectorAll('img[data-brand-art]')].filter(image=>image.getClientRects().length>0)";
        const imageCount = await evaluate(artwork + ".length");
        assert.ok(imageCount >= 4, "the selected artwork is present"); count++;
        for (let i = 0; i < imageCount; i++) {
          await evaluate(artwork + `[${i}].scrollIntoView({block:'center'})`);
          await until(artwork + `[${i}].complete && ` + artwork + `[${i}].naturalWidth>0`, "Icons8 artwork loads at " + width);
        }
        assert.ok(await evaluate(artwork + ".every(image=>image.alt==='' && image.getAttribute('aria-hidden')==='true')"), "decorative artwork does not repeat screen-reader content"); count++;
        assert.ok(await evaluate("Boolean(document.querySelector('footer a[href=\"https://icons8.com/\"]'))"), "visible provider credit is retained"); count++;
        await evaluate("window.scrollTo(0,0)");
        const state = await evaluate(`({path:location.pathname,headings:document.querySelectorAll('h1').length,main:!!document.querySelector('main#main-content'),buttons:[...document.querySelectorAll('form button')].map(b=>b.textContent),overflow:document.documentElement.scrollWidth>innerWidth+1,errors:window.landingErrors,links:[...document.querySelectorAll('a')].map(a=>a.getAttribute('href'))})`);
        assert.equal(state.path, "/"); count++;
        assert.equal(state.headings, 1); assert.equal(state.main, true); count++;
        assert.deepEqual(state.buttons, ["Continue with GitHub", "Continue with Google"]); count++;
        assert.equal(state.overflow, false, "no horizontal overflow at " + width); count++;
        assert.deepEqual(state.errors, [], "no hydration/runtime errors at " + width); count++;
        for (const link of ["/auth/sign-in", "/auth/sign-up", "/help", "/privacy", "/terms"]) assert.ok(state.links.includes(link)); count++;
        await fs.mkdir(path.resolve(__dirname, "../validation-results"), { recursive: true });
        const screenshot = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
        await fs.writeFile(path.resolve(__dirname, "../validation-results/landing-" + width + ".png"), Buffer.from(screenshot.data, "base64"));
        const layout = await page.send("Page.getLayoutMetrics");
        const full = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.ceil(layout.cssContentSize.height), scale: 1 } });
        await fs.writeFile(path.resolve(__dirname, "../validation-results/landing-full-" + width + ".png"), Buffer.from(full.data, "base64"));
      }
      const initiallyDark = await evaluate("document.documentElement.classList.contains('dark')");
      await evaluate("document.querySelector('button[aria-label^=\"Switch to\"]').click()");
      await until("document.documentElement.classList.contains('dark')!==" + initiallyDark, "theme toggle changes the selected theme"); count++;
      if (initiallyDark) await evaluate("document.querySelector('button[aria-label^=\"Switch to\"]').click()");
      await until("document.documentElement.classList.contains('dark')", "dark theme applies"); count++;
      const dark = await page.send("Page.captureScreenshot", { format: "png" }); await fs.writeFile(path.resolve(__dirname, "../validation-results/landing-dark.png"), Buffer.from(dark.data, "base64"));
      await evaluate("document.querySelector('a[href=\"/auth/sign-in\"]').click()");
      await until("location.pathname==='/auth/sign-in' && document.body.textContent.includes('Sign in with google') && document.body.textContent.includes('Sign in with github')", "explicit Log in link opens the existing sign-in page"); count++;
      await evaluate("document.querySelector('a[href=\"/auth/sign-up\"]').click()");
      await until("location.pathname==='/auth/sign-up' && document.body.textContent.includes('Sign up with Google') && document.body.textContent.includes('Sign up with GitHub')", "sign-in links to registration with both providers"); count++;
      assert.ok(await evaluate("!document.querySelector('input[type=password]') && document.querySelectorAll('h1').length===1"), "provider registration does not ask for a separate password"); count++;
      assert.equal(await evaluate("document.documentElement.scrollWidth>innerWidth+1"), false, "registration remains inside the viewport"); count++;
      await evaluate("document.querySelector('a[href=\"/auth/sign-in\"]').click()");
      await until("location.pathname==='/auth/sign-in' && document.body.textContent.includes('Sign in with github')", "registration returns to the existing sign-in flow"); count++;
      console.log(`Passed ${count} real browser public landing/layout/theme/navigation checks in an isolated profile.`);
    } finally {
      page?.close(); if (browser) { await browser.send("Browser.close").catch(() => {}); browser.close(); }
      if (child && child.exitCode === null && child.signalCode === null) { await Promise.race([new Promise(resolve => child.once("exit", resolve)), delay(5000)]); if (child.exitCode === null && child.signalCode === null) child.kill(); }
      const resolved = path.resolve(profile); assert.equal(path.dirname(resolved).toLowerCase(), path.resolve(os.tmpdir()).toLowerCase()); assert.ok(path.basename(resolved).startsWith("buildify-landing-test-"));
      for (let i = 0; i < 100; i++) { try { await fs.rm(resolved, { recursive: true, force: true }); break; } catch { if (i === 99) throw Error("Temporary landing profile cleanup failed"); await delay(100); } }
    }
  });
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
