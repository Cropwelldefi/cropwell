// Uses the real staking form on the Earn page against a local copy of Base (an anvil fork), with real quotes from SITE_URL: stake ETH, then unstake all of it.
// No real funds and no keys. Needs a built site and anvil (getfoundry.sh). Usage: SITE_URL=https://… node scripts/try-stake.js lido-wsteth
const { spawn } = require("child_process"), { ethers } = require("ethers"), { chromium } = require("playwright"), config = require("../site/js/mainnet-config.js");
const v = config.stakes.find((s) => s.id === process.argv[2]), id = v.chain, chain = config.chains[id], me = "0x00000000000000000000000000000000C0FFEE01", port = 8700, web = 8900, site = process.env.SITE_URL.replace(/\/$/, ""), PUT = 10n ** 17n;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), need = (ok, why) => { if (!ok) throw new Error(why); };

(async () => {
  // A public node sometimes doesn't know the newest block yet, and then the copy stops at once. So it is started again.
  let anvil, ready = false, over = false; const copy = () => { anvil = spawn("anvil", ["--fork-url", chain.rpc, "--chain-id", id, "--port", port, "--auto-impersonate", "--retries", "8", "--compute-units-per-second", "120", "--silent"], { stdio: "inherit" }); anvil.on("exit", (code) => { if (code && !over && !ready) setTimeout(copy, 3000); }); };
  copy(); const serve = spawn(process.execPath, [__dirname + "/serve.js"], { env: { ...process.env, PORT: web }, stdio: "ignore" });
  let browser, failed, page; const open = new Map();
  try {
    const p = new ethers.JsonRpcProvider(`http://127.0.0.1:${port}`, Number(id), { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
    for (let i = 0; ; i++) try { await p.send("eth_blockNumber", []); ready = true; break; } catch (e) { if (i > 60) throw e; await sleep(1000); }
    const token = new ethers.Contract(chain.tokens[v.asset].address, ["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)"], p), project = config.fee.recipient;
    await p.send("anvil_setBlockTimestampInterval", [1]); await p.send("anvil_setBalance", [me, ethers.toQuantity(10n ** 18n)]);
    const tip = BigInt(await new ethers.JsonRpcProvider(chain.rpc, Number(id), { staticNetwork: true }).send("eth_maxPriorityFeePerGas", []));

    browser = await chromium.launch(); page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); const errors = [], sent = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/swap?*", async (r) => { const a = await fetch(site + "/api/swap" + new URL(r.request().url()).search); await r.fulfill({ status: a.status, contentType: "application/json", body: await a.text() }); });
    await page.exposeFunction("ask", async (method, params) => {
      if (/^wallet_/.test(method)) return null;
      if (/accounts/i.test(method)) return [me];
      // The tip the real network suggests, as a wallet would use. The copy's own is far higher, and some market makers pay less for it.
      if (method === "eth_sendTransaction") { sent.push(params[0]); const base = BigInt((await p.send("eth_getBlockByNumber", ["latest", false])).baseFeePerGas || 0); params = [{ ...params[0], maxPriorityFeePerGas: ethers.toQuantity(tip), maxFeePerGas: ethers.toQuantity(base * 2n + tip) }]; }
      const call = {}; open.set(call, [method, Date.now()]);
      try { return await p.send(method, params || []); } catch (e) { const why = e.error?.message || e.message; console.log(`note ${method}: ${why.slice(0, 300)}`); return { failed: why, data: e.error?.data ?? e.info?.error?.data }; } finally { open.delete(call); }
    });
    await page.addInitScript(() => { window.ethereum = { on() {}, request: async ({ method, params }) => { const x = await window.ask(method, params); if (x?.failed) throw Object.assign(new Error(x.failed), { code: 3, data: x.data }); return x; } }; });
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${v.id}-${name}.png`, fullPage: true }); };
    await page.goto(`http://127.0.0.1:${web}/#earn/${v.id}`); await page.locator("#m-wallet").click(); await page.locator("#pick [data-w]").click(); await page.locator("#m-wallet").filter({ hasText: "0x" }).waitFor({ timeout: 60000 });
    const act = async (mode, text, most) => {
      await page.locator(`[data-em=${mode}]`).click(); if (text) await page.fill("#m-amt", text); else await page.locator("#m-max").click(); const n = sent.length;
      await page.waitForFunction(() => /\d/.test(document.querySelector("#m-got").textContent) || document.querySelector("#m-hint").textContent, null, { timeout: 60000 }); await shot(mode);
      await page.locator("#m-go").click({ timeout: 30000 }); await page.locator("#pick[open] [data-ok]").or(page.locator("#m-hint:not(:empty)")).first().waitFor({ timeout: 90000 });
      let why = await page.locator("#m-hint").innerText(); need(!why, `${mode}: ${why}`); await shot(mode + "-review"); await page.locator("#pick [data-ok]").click();
      // When the price got worse, the page shows the new numbers and asks again.
      for (let i = 0; ; i++) {
        await page.waitForFunction(() => document.querySelector("#pick[open] [data-ok]") || document.querySelector("#m-hint")?.textContent || (document.querySelector("#m-amt")?.value === "" && !document.querySelector("#m-amt").disabled), null, { timeout: 90000 });
        if (!await page.locator("#pick[open] [data-ok]").count()) break; need(i < 3, mode + ": asked again too often"); await page.locator("#pick [data-ok]").click();
      }
      why = await page.locator("#m-hint").innerText(); need(!why, `${mode}: ${why}`); need(sent.length - n <= most, `${mode}: ${sent.length - n} transactions`);
    };
    const f0 = await p.getBalance(project), e0 = await p.getBalance(me); await act("deposit", "0.1", 1);
    const got = await token.balanceOf(me), f1 = await p.getBalance(project); need(got > PUT / 2n && got < PUT, `received ${got}`); need(f1 - f0 === PUT * BigInt(config.fee.bps) / 10000n, "the project fee was " + (f1 - f0));
    const t0 = await token.balanceOf(project); await act("withdraw", null, 2);
    need(await token.balanceOf(me) === 0n, "some of the token was left"); need(await token.allowance(me, config.allowanceHolder) === 0n, "an allowance was left"); need(await token.balanceOf(project) - t0 === got * BigInt(config.fee.bps) / 10000n, "the fee on unstaking is not as stated");
    const lost = Number(e0 - await p.getBalance(me)) / Number(PUT); need(lost > 0 && lost < 0.03, `the round trip cost ${(lost * 100).toFixed(2)}%`);
    need(sent.every((t) => [token.target, config.allowanceHolder].some((a) => a.toLowerCase() === t.to.toLowerCase())), "an unexpected transaction was sent");
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page is wider than the screen"); need(!errors.length, "script error: " + errors[0]); await shot("after");
    console.log(`ok   ${v.name}: 0.1 ETH became ${ethers.formatEther(got)} ${v.asset} and went back, the round trip cost ${(lost * 100).toFixed(2)}% with network costs`);
  } catch (e) {
    failed = e;
    // Where it stopped: what the page says, and calls the copy had not answered.
    console.log("note the page says: " + await page?.locator("#m-log").innerText({ timeout: 2000 }).catch(() => "-")); for (const [method, at] of open.values()) console.log(`note ${method} unanswered for ${Math.round((Date.now() - at) / 1000)} s`);
  } finally { await browser?.close(); over = true; anvil.kill(); serve.kill(); }
  if (failed) { console.log(`FAIL ${v.name}: ${failed.message}`); process.exit(1); }
})();
