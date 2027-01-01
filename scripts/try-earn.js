// Uses the real Earn page against a local copy of each mainnet (an anvil fork): deposit, part withdrawal, full withdrawal.
// No real funds and no keys: the copy lets us act as a test address, and money is moved to it from a large holder inside the copy only.
// Needs a built site and anvil (getfoundry.sh). Usage: node scripts/try-earn.js 8453
const { spawn } = require("child_process"), { ethers } = require("ethers"), { chromium } = require("playwright"), config = require("../site/js/mainnet-config.js"), V = require("../site/js/mainnet-vault.js");
const id = process.argv[2], chain = config.chains[id], vaults = config.vaults.filter((v) => v.chain === id), me = "0x00000000000000000000000000000000C0FFEE01", port = 8600 + Number(id) % 97, web = port + 200, rpc = `http://127.0.0.1:${port}`;
// Money given to the test address, then what it deposits and first takes out. For WETH the page must make the missing 0.03 from ETH.
const PLAN = { WETH: ["0.02", "0.05", "0.02"], cbBTC: ["0.01", "0.006", "0.0025"], other: ["100", "60", "25"] };
// Morpho's own contract holds the most of each token.
const HOLDER = { 8453: "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb", 4663: "0x9D53d5E3bd5E8d4Cbfa6DB1ca238AEA02E651010" }[id];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), need = (ok, why) => { if (!ok) throw new Error(why); };

(async () => {
  const anvil = spawn("anvil", ["--fork-url", chain.rpc, "--chain-id", id, "--port", port, "--auto-impersonate", "--retries", "8", "--compute-units-per-second", "120", "--silent"], { stdio: "inherit" }), serve = spawn(process.execPath, [__dirname + "/serve.js"], { env: { ...process.env, PORT: web }, stdio: "ignore" });
  let browser, failed;
  try {
    const p = new ethers.JsonRpcProvider(rpc, Number(id), { staticNetwork: true, batchMaxCount: 1 });
    for (let i = 0; ; i++) try { await p.send("eth_blockNumber", []); break; } catch (e) { if (i > 60) throw e; await sleep(1000); }
    const move = new ethers.Interface(["function transfer(address,uint256)"]), assets = [...new Set(vaults.map((v) => v.asset))], erc = (k) => new ethers.Contract(chain.tokens[k].address, V.TOKEN, p);
    for (const a of [me, HOLDER]) await p.send("anvil_setBalance", [a, ethers.toQuantity(10n ** 18n)]);
    for (const k of assets) { const u = ethers.parseUnits((PLAN[k] || PLAN.other)[0], chain.tokens[k].dec); await p.waitForTransaction(await p.send("eth_sendTransaction", [{ from: HOLDER, to: chain.tokens[k].address, data: move.encodeFunctionData("transfer", [me, u]) }])); need(await erc(k).balanceOf(me) === u, "the test address has no " + k); }

    browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), errors = [], sent = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.exposeFunction("ask", async (method, params) => {
      if (/^wallet_/.test(method)) return null;
      if (/accounts/i.test(method)) return [me];
      if (method === "eth_sendTransaction") sent.push(params[0]);
      try { return await p.send(method, params || []); } catch (e) { return { failed: e.error?.message || e.message, data: e.error?.data ?? e.info?.error?.data }; }
    });
    await page.addInitScript((n) => { localStorage.setItem("cw-main", n); window.ethereum = { on() {}, request: async ({ method, params }) => { const x = await window.ask(method, params); if (x?.failed) throw Object.assign(new Error(x.failed), { code: 3, data: x.data }); return x; } }; }, id);
    await page.goto(`http://127.0.0.1:${web}/#earn`); await page.locator("#m-wallet").click(); await page.locator("#pick [data-w]").click();
    await page.locator("#m-wallet").filter({ hasText: "0x" }).waitFor({ timeout: 60000 });
    const bad = [];
    for (const v of vaults) try {
      const dec = chain.tokens[v.asset].dec, u = (n) => ethers.parseUnits(n, dec), [have, put, take] = PLAN[v.asset] || PLAN.other, eth = v.asset === "WETH", token = erc(v.asset), vault = new ethers.Contract(v.address, V.VAULT, p), start = await token.balanceOf(me), from = sent.length;
      await page.goto(`http://127.0.0.1:${web}/#earn/${v.id}`); await page.waitForFunction(() => /\d/.test(document.querySelector("#e-bal")?.textContent || ""), null, { timeout: 60000 });
      // Rounding can cost a hair, and interest during the test can add one.
      const near = (x, y) => x * 10000n >= y * 9998n && x * 10000n <= y * 10001n;
      const act = async (mode, text, signatures) => {
        const before = sent.length; await page.locator(`[data-em=${mode}]`).click(); if (text) await page.fill("#e-amt", text); else await page.locator("#e-max").click();
        await page.locator("#e-go").click(); await page.locator("#pick[open] [data-ok]").or(page.locator("#e-hint:not(:empty)")).first().waitFor({ timeout: 90000 });
        const why = await page.locator("#e-hint").innerText(); need(!why, `${mode}: ${why}`);
        if (process.env.SHOTS && v === vaults[0]) await page.screenshot({ path: `${process.env.SHOTS}/${id}-${mode}-${text || "all"}.png` });
        await page.locator("#pick [data-ok]").click();
        for (let i = 0; i < 180 && !(sent.length === before + signatures && await page.locator("#e-go").filter({ hasNotText: "Working" }).count()) && !await page.locator("#e-hint").innerText(); i++) await sleep(500);
        const hint = await page.locator("#e-hint").innerText(); need(!hint, `${mode}: ${hint}`); need(sent.length === before + signatures, `${mode}: ${sent.length - before} transactions`);
        await page.locator("#e-go").filter({ hasNotText: "Working" }).waitFor();
        const [wallet, shares] = [await token.balanceOf(me), await vault.balanceOf(me)], worth = shares ? await vault.previewRedeem(shares) : 0n;
        console.log(`ok   ${v.name}, ${mode} ${text || "everything"}: wallet ${ethers.formatUnits(wallet, dec)}, vault ${ethers.formatUnits(worth, dec)} ${v.asset}`); return { wallet, shares, worth };
      };
      // A vault that has reached its manager's limit refuses every deposit. The page must say so and keep the button off.
      const [room] = await V.rooms({ ethers, runner: p, vaults: [v] });
      if (room != null && room < u(put)) {
        await page.fill("#e-amt", put); await page.locator("#e-hint").filter({ hasText: /not taking deposits|takes at most/ }).waitFor({ timeout: 30000 }); need(await page.locator("#e-go").isDisabled() && sent.length === from, "the deposit button is still on");
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${v.id}-full.png` });
        await page.locator("[data-em=withdraw]").click(); need(!await page.locator("#e-hint").innerText(), "the notice also covers withdrawals"); console.log(`ok   ${v.name}: full, so the page keeps deposits off. Deposit and withdrawal not tried`); continue;
      }
      console.log("     backed by: " + (await page.locator("#e-back").innerText()).replace(/\s+/g, " "));
      let s = await act("deposit", put, eth ? 3 : 2); need(near(s.worth, u(put)) && s.wallet === (eth ? 0n : start - u(put)), "wrong amounts after the deposit");
      need(await token.allowance(me, v.address) === 0n, "an allowance was left behind");
      if (v === vaults[0]) { await page.goto(`http://127.0.0.1:${web}/#earn`); await page.locator(".mine").waitFor({ timeout: 30000 }); need(await page.locator("#r-vault tr").count() === config.vaults.length && await page.locator("#r-stake tr").count() === config.stakes.length, "the list is not complete"); await page.locator(".rates .apy").filter({ hasText: "%" }).nth(config.vaults.length + config.stakes.length).waitFor({ timeout: 30000 }).catch(() => {});
        console.log("     list: " + (await page.locator("#r-vault tr, #r-stake tr").evaluateAll((l) => l.map((x) => x.querySelector("a").textContent + " " + [...x.querySelectorAll("td[data-h]")].map((y) => y.textContent).join(" ")))).join("; ")); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${id}-list.png`, fullPage: true }); await page.goto(`http://127.0.0.1:${web}/#earn/${v.id}`); await page.waitForFunction(() => /\d/.test(document.querySelector("#e-pos")?.textContent || "")); }
      s = await act("withdraw", take, 1); need(near(s.worth, u(put) - u(take)) && s.wallet >= u(take), "wrong amounts after a part withdrawal");
      s = await act("withdraw", null, 1); need(s.shares === 0n && near(s.wallet, eth ? u(put) : start), "something stayed in the vault");
      if (eth) { await page.locator("#e-unwrap").click(); for (let i = 0; i < 60 && await token.balanceOf(me); i++) await sleep(500); need(await token.balanceOf(me) === 0n && await p.getBalance(me) > 99n * 10n ** 16n, "WETH was not turned back into ETH"); }
      need(sent.slice(from).every((t) => [token.target, v.address].some((a) => a.toLowerCase() === t.to.toLowerCase())), "an unexpected transaction was sent");
      need(!errors.length, "script error: " + errors[0]);
    } catch (e) { bad.push(v.name); console.log(`FAIL ${v.name}: ${e.message.split("\n")[0]}`); }
    if (bad.length) throw new Error(bad.join(", "));
  } catch (e) { failed = e; } finally { await browser?.close(); anvil.kill(); serve.kill(); }
  if (failed) { console.log(`FAIL ${chain.name}: ${failed.message}`); process.exit(1); }
})();
