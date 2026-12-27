// Checks the site as a visitor sees it: reachable, on the latest release, working in both languages.
// SITE_URL: address to check. WAIT_MINUTES: how long to wait for a new release. VERSION=report: only print the version, and skip what an older release may not have.
// COMMIT: the release that must be online. VERSION=any: accept whichever release is online. With neither, it must match this checkout.
const { execFileSync } = require("child_process"), path = require("path"), { chromium } = require("playwright");
const url = (process.env.SITE_URL || "https://cropwell-defi.netlify.app").replace(/\/$/, ""), root = path.join(__dirname, "..");
const PARTS = ["src", "site", "netlify", "protocol", "scripts", "test", "package.json", "package-lock.json", "netlify.toml"];   // same list as `ignore` in netlify.toml
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000)), problems = [];
const check = async (name, f) => { try { console.log("ok   " + name + ": " + ((await f()) ?? "")); } catch (e) { problems.push(name); console.log("FAIL " + name + ": " + e.message.split("\n")[0]); } };
const need = (ok, message) => { if (!ok) throw new Error(message); };
async function get(file) {
  let last;
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url + file, { cache: "no-store", signal: AbortSignal.timeout(20000) }); if (r.status < 500) return r; last = new Error("HTTP " + r.status); } catch (e) { last = e; }
    await sleep(5);
  }
  throw last;
}
const same = (commit) => { try { execFileSync("git", ["diff", "--quiet", commit, "HEAD", "--", ...PARTS], { cwd: root, stdio: "ignore" }); return true; } catch { return false; } };

(async () => {
  await check("public", async () => {
    const r = await get("/"); need(r.ok, `HTTP ${r.status}`);
    need(/<title>[^<]*Cropwell/.test(await r.text()), "the page is not Cropwell; the project may be private");
    need(/default-src 'self'/.test(r.headers.get("content-security-policy") || ""), "security headers are missing");
  });
  await check("latest release", async () => {
    const until = Date.now() + Number(process.env.WAIT_MINUTES || 0) * 60000;
    for (;;) {
      const r = await get("/data/version.json"), commit = r.ok ? (await r.json().catch(() => ({}))).commit : null;
      if (process.env.VERSION === "report" || (process.env.VERSION === "any" && commit)) return commit || "no version file yet";
      if (commit && (process.env.COMMIT ? commit === process.env.COMMIT : same(commit))) return commit;
      need(Date.now() < until, commit ? `online: ${commit}, which is not the latest` : "no version file online");
      await sleep(20);
    }
  });
  if (process.env.VERSION !== "report") await check("practice app and the preview-only owner page are not online", async () => {
    for (const file of ["js/app.js", "js/contracts.js", "vendor/sandbox.js", "data/deployments.json", "owner/", "owner/page.js"]) need((await get("/" + file)).status === 404, file + " is still online");
  });
  // A pull request runs this against the current release, which may not have the AI connection yet.
  if (process.env.VERSION !== "report") await check("AI connection", async () => {
    const say = async (method, params = {}) => {
      const r = await fetch(url + "/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(20000) }), t = await r.text();
      need(r.ok, `HTTP ${r.status}`); return JSON.parse(t.startsWith("{") ? t : t.match(/^data: (\{.*)$/m)[1]).result;
    };
    need((await say("tools/list")).tools.length === 3, "the tools are missing");
    const r = await say("tools/call", { name: "get_swap_quote", arguments: { network: "Base", pay: "ETH", receive: "USDC", amount: "0.002" } });
    need(!r.isError, r.content[0].text);
    const q = JSON.parse(r.content[0].text); need(q.reviewLink === url + "/swap/8453/ETH/USDC/0.002", "wrong review link"); need((await get("/swap/8453/ETH/USDC/0.002")).ok, "the review link does not open");
    return `0.002 ETH gives about ${q.receivesAbout}`;
  });
  const browser = await chromium.launch();
  for (const [lang, width] of [["en", 1280], ["zh", 390]]) await check(`works in ${lang}`, async () => {
    const page = await browser.newPage({ viewport: { width, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript((l) => localStorage.setItem("cw-lang", l), lang);
    await page.goto(url + "/", { waitUntil: "load", timeout: 45000 });
    const home = await page.locator("body").innerText();
    need(/\d%/.test(home) && !/\{\w+\}/.test(home), "the home page is incomplete");
    need(/[\u4e00-\u9fff]/.test(await page.locator("#risks").innerText()) === (lang === "zh"), "wrong language");
    // A pull request is tried against the release before it, which may still have older links.
    if (process.env.VERSION !== "report") {
      const broken = await page.evaluate(() => [...document.querySelectorAll("a[href^='#']")].map((a) => a.hash).filter((h) => !/^#(earn|pool|bridge|futures|launch)/.test(h) && !document.querySelector(h)));
      need(!broken.length, "links to missing pages: " + broken.join(", "));
    }
    for (const [tab, name] of [["mainnet", "swap"], ["earn", "earn"], ["pool", "liquidity"], ["bridge", "bridge"]]) {
      await page.goto(`${url}/#${tab}`); const full = () => document.querySelector("#mainnet").innerText.length > 200;
      need(await page.waitForFunction(full, null, { timeout: 15000 }).then(() => true, () => false), `the mainnet ${name} page is empty`);
      await page.waitForTimeout(2500); need(await page.evaluate(full), `the mainnet ${name} page went empty`);
    }
    if (process.env.VERSION !== "report") {
      await page.goto(`${url}/#stats`); await page.waitForFunction(() => !/Loading|加载中/.test(document.querySelector("#stats").innerText) && /\d/.test(document.querySelector("#st-swaps b").textContent), null, { timeout: 20000 });
      await page.goto(`${url}/#tokens`); await page.waitForSelector("#tk-list .tk", { timeout: 20000 });
      const { launch } = require("../site/js/mainnet-config.js"), sends = await page.evaluate(() => fetch("/js/mainnet-config.js", { cache: "no-store" }).then((r) => r.text())).then((t) => t.match(/\bsend: (\w+), open:/)?.[1]);
      need(sends === String(launch.send), `the launch switch online is ${sends}, not ${launch.send}`);
      if (!launch.send) { await page.goto(`${url}/#launch`); await page.locator("#mainnet").getByText(/Launches are not open yet|发行尚未开放/).first().waitFor({ timeout: 20000 }); }
      await page.goto(`${url}/#futures`); await page.locator("#x-live.on").waitFor({ timeout: 20000 }); if (!require("../site/js/mainnet-config.js").perps.open) need(/not open yet|尚未开放/.test(await page.locator("#x-go").innerText()) && await page.locator("#x-go").isDisabled(), "futures trading is not closed");
    }
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page is wider than the screen");
    need(!errors.length, "script error: " + errors[0]);
    await page.close();
    return "home, swap, earn, liquidity, live data and token list";
  });
  await browser.close();
  if (problems.length) { console.log("\nProblems: " + problems.join(", ")); process.exit(1); }
})();
