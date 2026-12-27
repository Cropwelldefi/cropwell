// Uses the real Liquidity page against a local copy of each mainnet (an anvil fork): add, earn fees, collect, withdraw half, withdraw everything.
// No real funds and no keys: the copy lets us act as a test address, and money is moved to it from a large holder inside the copy only.
// Needs a built site and anvil (getfoundry.sh). Usage: node scripts/try-pool.js 8453
const { spawn } = require("child_process"), { ethers } = require("ethers"), { chromium } = require("playwright"), config = require("../site/js/mainnet-config.js"), Lp = require("../site/js/mainnet-lp.js");
const id = process.argv[2], chain = config.chains[id], me = "0x00000000000000000000000000000000C0FFEE01", port = 8600 + Number(id) % 97, web = port + 200, rpc = `http://127.0.0.1:${port}`, owner = config.fee.recipient;
// Morpho's own contract holds the most of each token. Router: developers.uniswap.org/docs/protocols/v3/deployments. It only makes other people's trades here.
const HOLDER = { 8453: "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb", 4663: "0x9D53d5E3bd5E8d4Cbfa6DB1ca238AEA02E651010" }[id], ROUTER = { 8453: "0x2626664c2603336E57B271c5C0b26F421741e481", 4663: "0xCaf681a66D020601342297493863E78C959E5cb2" }[id].toLowerCase();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), need = (ok, why) => { if (!ok) throw new Error(why); }, E18 = 10n ** 18n;

(async () => {
  const anvil = spawn("anvil", ["--fork-url", chain.rpc, "--chain-id", id, "--port", port, "--auto-impersonate", "--retries", "8", "--compute-units-per-second", "120", "--silent"], { stdio: "inherit" }), serve = spawn(process.execPath, [__dirname + "/serve.js"], { env: { ...process.env, PORT: web }, stdio: "ignore" });
  let browser, failed;
  try {
    const p = new ethers.JsonRpcProvider(rpc, Number(id), { staticNetwork: true, batchMaxCount: 1 });
    for (let i = 0; ; i++) try { await p.send("eth_blockNumber", []); break; } catch (e) { if (i > 60) throw e; await sleep(1000); }
    const erc = (a) => new ethers.Contract(a, [...Lp.TOKEN, "function transfer(address,uint256) returns (bool)"], p), manager = new ethers.Contract(chain.lp.manager, Lp.MANAGER, p), weth = erc(chain.tokens.WETH.address);
    const router = new ethers.Interface(["function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) payable returns (uint256)"]);
    const send = async (from, to, data, value = 0n) => { const r = await p.waitForTransaction(await p.send("eth_sendTransaction", [{ from, to, data, value: ethers.toQuantity(value) }])); need(r.status === 1, "a preparation step failed"); return r; };
    await p.send("anvil_setBalance", [me, ethers.toQuantity(10n * E18)]); await p.send("anvil_setBalance", [HOLDER, ethers.toQuantity(10000n * E18)]);
    const names = [...new Set(chain.lp.pools.map((x) => x.token))], meta = (k) => Lp.meta(chain, k), token = (k) => erc(meta(k).address), start = {};
    // Main assets come from the large holder. Every other token is bought in its own pool.
    const buy = (address, fee) => send(HOLDER, ROUTER, router.encodeFunctionData("exactInputSingle", [[weth.target, address, fee, me, E18 / 2n, 0n, 0n]]), E18 / 2n);
    for (const k of names) {
      if (chain.tokens[k]) await send(HOLDER, meta(k).address, token(k).interface.encodeFunctionData("transfer", [me, ethers.parseUnits(k === "cbBTC" ? "1" : "20000", meta(k).dec)]));
      else await buy(meta(k).address, chain.lp.pools.find((x) => x.token === k).fee);
      start[k] = await token(k).balanceOf(me); need(start[k] > 0n, `no ${k} arrived`);
    }
    const EXTRA = { 8453: { address: "0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22", fee: 500 }, 4663: { address: "0x0E0d2C89a5a019FE1cF762e5e33187631DACC21B", fee: 10000 } }[id]; await buy(EXTRA.address, EXTRA.fee);

    browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), errors = [], sent = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.exposeFunction("ask", async (method, params) => {
      if (/^wallet_/.test(method)) return null;
      if (/accounts/i.test(method)) return [me];
      if (method === "eth_sendTransaction") sent.push(params[0]);
      try { return await p.send(method, params || []); } catch (e) { return { failed: e.error?.message || e.message, data: e.error?.data ?? e.info?.error?.data }; }
    });
    await page.addInitScript((n) => { localStorage.setItem("cw-main", n); window.ethereum = { on() {}, request: async ({ method, params }) => { const x = await window.ask(method, params); if (x?.failed) throw Object.assign(new Error(x.failed), { code: 3, data: x.data }); return x; } }; }, id);
    await page.goto(`http://127.0.0.1:${web}/#pool`); await page.locator("#m-wallet").click(); await page.locator("#pick [data-w]").click();
    await page.waitForFunction(() => /\d/.test(document.querySelector("#p-bal-eth")?.textContent) && !document.querySelector("#p-info")?.textContent.includes("–Fee"), null, { timeout: 90000 });

    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${id}-${name}.png`, fullPage: true }); };
    let done = 0;
    // Presses the button that opens the review, confirms it, and waits for the given number of new transactions.
    const act = async (name, press, times) => {
      const before = { eth: await p.getBalance(me) }; await press();
      await page.locator("#pick[open] [data-ok]").or(page.locator("#p-hint:not(:empty)")).first().waitFor({ timeout: 90000 });
      const why = await page.locator("#p-hint").innerText(); need(!why, `${name}: ${why}`);
      const text = await page.locator("#pick").innerText(); await page.locator("#pick").evaluate((x) => { x.scrollTop = 0; }); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${id}-${name}.png` });
      if (await page.locator("#p-sure").count()) { need(await page.locator("#pick [data-ok]").isDisabled(), "the risk was not confirmed first"); await page.check("#p-sure"); }
      await page.locator("#pick [data-ok]").click(); done += times;
      // The page keeps its newest ten transactions, so the total is counted here and the page only has to show the last one as done.
      for (let i = 0; i < 360 && (sent.length < done || !await page.locator("#m-log li:first-child .ok").count()) && !await page.locator("#p-hint:not(:empty)").count(); i++) await sleep(250);
      const hint = await page.locator("#p-hint").innerText(); need(!hint, `${name}: ${hint}`); need(sent.length === done, `${name}: ${sent.length} transactions were sent, not ${done}`);
      await page.waitForFunction(() => !document.querySelector("#m-wallet").disabled, null, { timeout: 90000 });
      console.log(`ok   ${chain.name}, ${name}`); return { text, gained: await p.getBalance(me) - before.eth };
    };
    const add = async (i, factor, eth, pool = chain.lp.pools[i]) => {
      if (pool) await page.selectOption("#p-pool", String(i)); await page.locator(`[data-pf="${factor}"]`).click(); await page.waitForFunction(() => /\d/.test(document.querySelector("#p-info dd")?.textContent), null, { timeout: 60000 });
      await page.fill("#p-eth", eth); need(Number(await page.inputValue("#p-token")) > 0, "the other amount was not filled in"); if (!i || !pool || pool === chain.lp.pools.find((x) => Lp.wild(chain, x))) await shot(`form-${i}`);
      const n = Number(await manager.balanceOf(me)), r = await act(`add-${pool?.token || "pasted"}-${pool?.fee || ""}-${factor}`, () => page.locator("#p-go").click(), 2);
      need(Number(await manager.balanceOf(me)) === n + 1, "no position was made for the user"); need(r.gained < 0n && -r.gained <= ethers.parseEther(eth) + E18 / 100n, "more ETH left the wallet than shown");
    };
    // Every listed pool gets one deposit, and every range is used.
    for (const i of chain.lp.pools.keys()) await add(i, [0, 1.25, 2][i % 3], Lp.wild(chain, chain.lp.pools[i]) ? "0.1" : "0.5");
    const n = chain.lp.pools.length; // The list can arrive a moment after the page is ready again.
    await page.waitForFunction((n) => document.querySelectorAll("[data-pos]").length === n, n, { timeout: 30000 }).catch(() => {}); need(await page.locator("[data-pos]").count() === n, "not every position is listed");
    need(await weth.balanceOf(me) === 0n, "wrapped ETH was left behind");

    // Other people trade back and forth, so that the first position earns fees in both assets.
    const pool = chain.lp.pools[0], tok = chain.tokens[pool.token].address, t0 = token(pool.token), trade = ethers.parseEther(id === "8453" ? "300" : "5");
    const swap = (a, b, amount, value) => send(HOLDER, ROUTER, router.encodeFunctionData("exactInputSingle", [[a, b, pool.fee, HOLDER, amount, 0n, 0n]]), value);
    await send(HOLDER, tok, t0.interface.encodeFunctionData("approve", [ROUTER, 2n ** 200n]));
    for (let i = 0; i < 3; i++) { const had = await t0.balanceOf(HOLDER); await swap(weth.target, tok, trade, trade); await swap(tok, weth.target, await t0.balanceOf(HOLDER) - had, 0n); }

    await page.locator("#lang-zh").click(); // the rest runs in Chinese
    const mine = await manager.tokenOfOwnerByIndex(me, 0), card = () => page.locator("[data-pos]").filter({ hasText: "#" + mine }), fees = await manager.collect.staticCall([mine, me, 2n ** 128n - 1n, 2n ** 128n - 1n], { from: me }); need(fees[0] > 0n && fees[1] > 0n, "the position earned nothing");
    const ethIs = BigInt(weth.target) < BigInt(tok) ? 0 : 1, had = { t: await t0.balanceOf(me), ot: await t0.balanceOf(owner), ow: await weth.balanceOf(owner) };
    const got = await act("collect", () => card().locator("[data-c]").click(), 1), cut = fees.map((f) => f * BigInt(config.lpFeeBps) / 10000n);
    need(await weth.balanceOf(owner) - had.ow === cut[ethIs] && await t0.balanceOf(owner) - had.ot === cut[1 - ethIs], "the project's share is not the stated share");
    need(await t0.balanceOf(me) - had.t === fees[1 - ethIs] - cut[1 - ethIs], "the user got a different amount of the token"); need(got.gained > -E18 / 1000n, "ETH went missing");
    need(!config.lpFeeBps || got.text.includes(owner), "the fee's destination was not shown"); need(/[\u4e00-\u9fff]/.test(got.text), "the review is not in Chinese");
    console.log(`     fees ${ethers.formatEther(fees[ethIs])} ETH and ${ethers.formatUnits(fees[1 - ethIs], chain.tokens[pool.token].dec)} ${pool.token}, project share ${ethers.formatEther(cut[ethIs])} and ${ethers.formatUnits(cut[1 - ethIs], chain.tokens[pool.token].dec)}`);

    const out = async (name, one, part) => act(name, async () => { await one.locator("[data-r]").click(); await page.locator(`#pick [data-part="${part}"]`).click(); }, 1);
    const full = (await manager.positions(mine)).liquidity; let r = await out("withdraw-half", card(), 50);
    need((await manager.positions(mine)).liquidity === full - full / 2n, "not half was withdrawn"); need(r.gained > E18 * 24n / 100n && r.gained < E18 * 26n / 100n, "the wrong amount of ETH came back");
    for (let left = n; left; left--) { r = await out(`withdraw-all-${left}`, page.locator("[data-pos]").first(), 100); need(Number(await manager.balanceOf(me)) === left - 1, "the position is still there"); }
    // A token that is not listed: paste its address, deposit, and take everything out again.
    await page.locator("#lang-en").click(); await page.selectOption("#p-pool", "0"); await page.fill("#p-paste", EXTRA.address); await page.locator("#p-add").click(); await page.locator("#p-about").or(page.locator(".paste .hint")).first().waitFor({ timeout: 90000 });
    await page.waitForFunction(() => document.querySelector("#p-about #p-signs")?.textContent.match(/scan|can|may|published|created/i) && !document.querySelector("#p-signs").textContent.includes("Checking"), null, { timeout: 60000 }).catch(() => {});
    need(await page.locator("#p-about").count(), "the pasted token was not accepted: " + (await page.locator(".paste .hint").allInnerTexts()).join()); console.log("     pasted token: " + (await page.locator("#p-about").innerText()).replace(/\s+/g, " "));
    need((await page.locator("#p-about").innerText()).toLowerCase().includes(EXTRA.address.toLowerCase()), "another token was chosen"); await add("pasted", 0, "0.1", null); await page.waitForFunction(() => document.querySelectorAll("[data-pos]").length === 1, null, { timeout: 60000 }); await out("withdraw-pasted", page.locator("[data-pos]").first(), 100); need(await manager.balanceOf(me) === 0n, "the pasted token's position is still there");
    for (const k of names) need(await token(k).balanceOf(me) >= start[k] * 98n / 100n, `${k} went missing`);
    need(await p.getBalance(me) > 98n * E18 / 10n, "ETH went missing"); need(await weth.balanceOf(me) === 0n, "wrapped ETH was left behind");
    const ok = [chain.lp.manager, EXTRA.address, ...names.map((k) => meta(k).address)].map((a) => a.toLowerCase()); need(sent.length === done && sent.every((t) => ok.includes(t.to.toLowerCase())), "an unexpected transaction was sent");
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page is wider than the screen"); need(!errors.length, "script error: " + errors[0]); await shot("end");
  } catch (e) { failed = e; } finally { await browser?.close(); anvil.kill(); serve.kill(); }
  if (failed) { console.log(`FAIL ${chain.name}: ${failed.message}`); process.exit(1); }
})();
