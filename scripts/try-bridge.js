// Uses the real Bridge page against a local copy of one mainnet (an anvil fork), with real quotes from SITE_URL.
// No real funds and no keys. It shows that the money leaves as promised: the fee to the project, the rest to Relay's deposit contract.
// Arrival on the other network cannot be tried this way, because Relay does not see the copy.
// Needs a built site and anvil (getfoundry.sh). Usage: SITE_URL=https://… node scripts/try-bridge.js 8453
const { spawn } = require("child_process"), { ethers } = require("ethers"), { chromium } = require("playwright"), config = require("../site/js/mainnet-config.js");
const id = process.argv[2], nets = config.bridge.nets, chain = nets[id], native = Object.keys(chain.tokens)[0], SOLANA = "999999999991", me = "0x00000000000000000000000000000000C0FFEE01", port = 8600 + Number(id) % 97, web = port + 200, rpc = `http://127.0.0.1:${port}`, site = process.env.SITE_URL.replace(/\/$/, "");
// An address that holds a lot of each token: Morpho's own contract, or, on BNB Chain, Venus' lending market.
const HOLDER = { 8453: "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb", 4663: "0x9D53d5E3bd5E8d4Cbfa6DB1ca238AEA02E651010", 1: "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb", 56: "0xfD5840Cd36d94D7229439859C0112a4185BC0255" }[id];
// What to send, where to, what arrives, how many transactions that takes. old: an allowance left over from before.
const TRIES = { 8453: [["ETH", "0.05", SOLANA, "SOL", 1], ["USDC", "50", "1", "USDC", 2]], 4663: [["ETH", "0.05", "8453", "ETH", 1], ["USDG", "50", "8453", "USDC", 2]], 1: [["ETH", "0.05", "56", "BNB", 1], ["USDT", "50", SOLANA, "USDC", 3, 1n]], 56: [["BNB", "0.1", "8453", "ETH", 1], ["USDT", "50", "1", "USDT", 2]] }[id];
const token = chain.tokens[TRIES[1][0]], RECIPIENT = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", FIFTY = 50n * 10n ** BigInt(token.dec);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), need = (ok, why) => { if (!ok) throw new Error(why); };

(async () => {
  // A public node sometimes doesn't know the newest block yet, and then the copy stops at once. So it is started again.
  let anvil, over = false; const copy = () => { anvil = spawn("anvil", ["--fork-url", chain.rpc, "--chain-id", id, "--port", port, "--auto-impersonate", "--retries", "8", "--compute-units-per-second", "120", "--silent"], { stdio: "inherit" }); anvil.on("exit", (code) => { if (code && !over && !ready) setTimeout(copy, 3000); }); };
  let ready = false; copy(); const serve = spawn(process.execPath, [__dirname + "/serve.js"], { env: { ...process.env, PORT: web }, stdio: "ignore" });
  let browser, failed;
  try {
    const p = new ethers.JsonRpcProvider(rpc, Number(id), { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
    for (let i = 0; ; i++) try { await p.send("eth_blockNumber", []); ready = true; break; } catch (e) { if (i > 60) throw e; await sleep(1000); }
    const erc = new ethers.Contract(token.address, ["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)"], p), move = new ethers.Interface(["function transfer(address,uint256)", "function approve(address,uint256)"]);
    // Some markets refuse to trade on prices that are seconds old, and nobody updates prices on the copy.
    // So the copy is taken again just before a swap, and its clock moves one second per block.
    const fund = async () => {
      await p.send("anvil_setBlockTimestampInterval", [1]); for (const a of [me, HOLDER]) await p.send("anvil_setBalance", [a, ethers.toQuantity(10n ** 18n)]);
      await p.waitForTransaction(await p.send("eth_sendTransaction", [{ from: HOLDER, to: token.address, data: move.encodeFunctionData("transfer", [me, 2n * FIFTY]) }]));
      need(await erc.balanceOf(me) === 2n * FIFTY, "the test account got no coins");
    };
    await fund();
    const tip = BigInt(await new ethers.JsonRpcProvider(chain.rpc, Number(id), { staticNetwork: true }).send("eth_maxPriorityFeePerGas", [])); console.log(`     tip on the real network: ${Number(tip) / 1e9} gwei`);

    browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }), errors = [], sent = [], hashes = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/swap?*", async (r) => { if (r.request().url().includes("kind=status")) await sleep(5000); const a = await fetch(site + "/api/swap" + new URL(r.request().url()).search); await r.fulfill({ status: a.status, contentType: "application/json", body: await a.text() }); });
    await page.exposeFunction("ask", async (method, params) => {
      if (/^wallet_/.test(method)) return null;
      if (/accounts/i.test(method)) return [me];
      if (method === "eth_sendTransaction") {
        sent.push(params[0]);
        // The wallet picks the tip. The copy's own tip is 1 gwei, about a thousand times what is usual on Base, and some market makers pay less for it.
        // So this uses what the real network suggests, as a wallet would.
        const base = BigInt((await p.send("eth_getBlockByNumber", ["latest", false])).baseFeePerGas || 0);
        params = [{ ...params[0], maxPriorityFeePerGas: ethers.toQuantity(tip), maxFeePerGas: ethers.toQuantity(base * 2n + tip) }];
      }
      try { const x = await p.send(method, params || []); if (method === "eth_sendTransaction") hashes.push(x); return x; } catch (e) { const failed = e.error?.message || e.message; console.log(`note ${method} to ${params?.[0]?.to || "-"} ${String(params?.[0]?.data).slice(0, 10)}: ${failed.slice(0, 300)}`); return { failed, data: e.error?.data ?? e.info?.error?.data }; }
    });
    await page.addInitScript(([n, l]) => { localStorage.setItem("cw-main", ["8453", "4663"].includes(n) ? n : "8453"); localStorage.setItem("cw-lang", l); window.ethereum = { on() {}, request: async ({ method, params }) => { const x = await window.ask(method, params); if (x?.failed) throw Object.assign(new Error(x.failed), { code: 3, data: x.data }); return x; } }; }, [id, process.env.SHOT_LANG || "en"]);
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${id}-${name}.png` }); };
    await page.goto(`http://127.0.0.1:${web}/#bridge`); await page.selectOption("#b-chain", id); await page.locator("#m-wallet").click(); await page.locator("#pick [data-w]").click();
    // Dollar coins at Relay's deposit contract, where the money ends up when 0x swaps it on the way.
    const usd = async () => { let sum = 0; for (const t of Object.values(chain.tokens)) if (t.kind === "USD") sum += Number(ethers.formatUnits(await erc.attach(t.address).balanceOf(config.bridge.depository), t.dec)); return sum; };
    for (const [sym, text, dest, to, steps, old] of TRIES) {
      if (old) await p.waitForTransaction(await p.send("eth_sendTransaction", [{ from: me, to: token.address, data: move.encodeFunctionData("approve", [config.allowanceHolder, old]) }]));
      const raw = ethers.parseUnits(text, chain.tokens[sym].dec), see = sym === native ? (a) => p.getBalance(a) : (a) => erc.balanceOf(a), who = [config.fee.recipient, config.bridge.depository], n = sent.length;
      await page.selectOption("#b-from", sym); await page.selectOption("#b-dest", dest); await page.selectOption("#b-to-coin", to); await page.waitForFunction(() => /\d/.test(document.querySelector("#b-bal")?.textContent), null, { timeout: 60000 });
      await page.fill("#b-amt", text); await page.waitForFunction(() => /\d/.test(document.querySelector("#b-got").textContent) || document.querySelector("#b-hint").textContent, null, { timeout: 30000 });
      if (dest === SOLANA) { await page.fill("#b-sol", RECIPIENT); await page.waitForFunction(() => !/…$/.test(document.querySelector("#b-found").textContent), null, { timeout: 30000 }); console.log("     " + await page.locator("#b-found").innerText()); }
      await shot(`${sym}-form`); { const why = await page.locator("#b-hint").innerText(); need(!why, `${sym}, before the review: ${why}`); }
      await page.locator("#b-go").click({ timeout: 30000 }); await page.locator("#pick[open] [data-ok]").or(page.locator("#b-hint:not(:empty)")).first().waitFor({ timeout: 90000 });
      const why = await page.locator("#b-hint").innerText(); need(!why, `${sym}: ${why}`);
      await shot(`${sym}-review`);
      if (dest === SOLANA) { need(await page.locator("#b-to").innerText() === RECIPIENT, "the review shows another Solana address"); need(await page.locator("#pick [data-ok]").isDisabled(), "it can be sent without the tick"); await page.check("#b-sure"); }
      if (sym === native) { await p.send("anvil_reset", [{ forking: { jsonRpcUrl: chain.rpc } }]); await fund(); }
      const before = await Promise.all(who.map(see)), dollars = await usd();
      await page.locator("#pick [data-ok]").click();
      // When the price got worse after the approval, the page shows the new numbers and asks again.
      for (let i = 0; ; i++) {
        await page.waitForFunction(() => document.querySelector("#pick[open] [data-ok]") || document.querySelector("#b-hint")?.textContent || (document.querySelector("#b-amt")?.value === "" && !document.querySelector("#b-amt").disabled), null, { timeout: 90000 });
        if (!await page.locator("#pick[open] [data-ok]").count()) break;
        need(i < 3, `${sym}: asked again too often`); if (dest === SOLANA) await page.check("#b-sure"); await page.locator("#pick [data-ok]").click();
      }
      const hint = await page.locator("#b-hint").innerText();
      // Says why a transaction failed after it was sent.
      if (hint && hashes.length) {
        const h = hashes.at(-1), got = await p.send("eth_getTransactionReceipt", [h]), t = await p.send("eth_getTransactionByHash", [h]);
        const again = await p.send("eth_call", [{ from: t.from, to: t.to, value: t.value, data: t.input }, "latest"]).then(() => "would work now", (e) => (e.error?.message || e.message).slice(0, 300));
        console.log(`note status ${got?.status}, gas ${BigInt(got?.gasUsed || 0)} of ${BigInt(t.gas)}, tip ${Number(t.maxPriorityFeePerGas || 0) / 1e9} gwei, tried again without a tip: ${again}`);
        // Every inner call that failed.
        const walk = (c, deep) => { if (c.error) console.log(`note ${" ".repeat(deep)}${c.type} ${c.to} ${String(c.input).slice(0, 10)}, gas ${BigInt(c.gasUsed || 0)} of ${BigInt(c.gas || 0)}: ${c.error} ${String(c.output || "").slice(0, 202)}`); for (const x of c.calls || []) walk(x, deep + 1); };
        await p.send("debug_traceTransaction", [h, { tracer: "callTracer" }]).then((c) => walk(c, 0), (e) => console.log("note no trace: " + e.message.slice(0, 200)));
      }
      need(!hint, `${sym}: ${hint}`); need(sent.length === n + steps, `${sym}: ${sent.length - n} transactions instead of ${steps}`);
      const after = await Promise.all(who.map(see)), fee = after[0] - before[0], rest = after[1] - before[1];
      need(fee === raw * BigInt(config.bridge.fee.bps) / 10000n, `${sym}: the fee was ${fee}`); const say = (x) => ethers.formatUnits(x, chain.tokens[sym].dec), got = await usd() - dollars;
      if (rest === 0n && got > 0) { console.log(`ok   ${chain.name}, ${text} ${sym} to ${to}: project fee ${say(fee)}, swapped on the way, Relay's deposit contract ${got.toFixed(4)} dollars`); continue; }
      need(rest * 1000n >= (raw - fee) * 998n && rest <= raw - fee, `${sym}: Relay got ${rest}, and ${got} dollars`);
      console.log(`ok   ${chain.name}, ${text} ${sym} to ${to}: project fee ${say(fee)}, Relay's deposit contract ${say(rest)}, 0x ${say(raw - fee - rest)}`);
    }
    await page.locator("#m-log").scrollIntoViewIfNeeded(); await shot("after");
    need(await erc.balanceOf(me) === FIFTY && await erc.allowance(me, config.allowanceHolder) === 0n, "wrong balance or an allowance was left behind");
    need(sent.every((t) => [token.address, config.allowanceHolder].some((a) => a.toLowerCase() === t.to.toLowerCase())), "an unexpected transaction was sent");
    need(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page is wider than the screen"); need(!errors.length, "script error: " + errors[0]);
  } catch (e) { failed = e; } finally { await browser?.close(); over = true; anvil.kill(); serve.kill(); }
  if (failed) { console.log(`FAIL ${chain.name}: ${failed.message}`); process.exit(1); }
})();
