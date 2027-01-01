// Uses the real Launch page against a local copy of each mainnet (an anvil fork): launch, a buy, a sell, collecting the creator's fees.
// No real funds and no keys. The switch launch.send is off in the settings: this first checks that nothing can be sent then, and turns it on inside the test browser only.
// Needs a built site and anvil (getfoundry.sh). Usage: node scripts/try-launch.js 8453
// Arc keeps its coin and its USDC token in one balance, which plain anvil cannot copy: set ANVIL to the one from Arc Foundry (github.com/circlefin/arc-foundry).
// Monad's main address does not keep the past blocks a copy needs, so the copy reads from Monad's second public address.
const { spawn } = require("child_process"), fs = require("fs"), { ethers } = require("ethers"), { chromium } = require("playwright"), config = require("../site/js/mainnet-config.js"), K = require("../site/js/mainnet-launch.js");
const id = process.argv[2], chain = config.launchNet(id), coin = chain.coin, own = chain.pairs[0], fmt = (x) => ethers.formatUnits(x, own.dec), friend = "0x2222222222222222222222222222222222222222", me = process.env.OWNER ? config.fee.recipient : ethers.getAddress("0x00000000000000000000000000000000c0ffee02"), port = 8700 + Number(id) % 97, web = port + 200, rpc = `http://127.0.0.1:${port}`, solc = require("../protocol/node_modules/solc");
const cut = K.split(K.terms(config.launch, 1000000, 1000000)), RATE = 10n ** 24n, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), need = (ok, why) => { if (!ok) throw new Error(why); }, near = (a, b) => a * 1000n >= b * 998n && a * 998n <= b * 1000n, about = (a, b) => a * 100n >= b * 97n && a * 100n <= b * 103n, DEAD = "0x000000000000000000000000000000000000dEaD";

(async () => {
  const out = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources: { "T.sol": { content: fs.readFileSync(__dirname + "/TestSwapper.sol", "utf8") } }, settings: { evmVersion: "cancun", optimizer: { enabled: true }, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } } }))), swapper = out.contracts?.["T.sol"]?.TestSwapper;
  if (!swapper) { console.log(JSON.stringify(out.errors)); process.exit(1); }
  const anvil = spawn(process.env.ANVIL || "anvil", [...(id === "5042" ? ["--network", "arc"] : []), "--fork-url", id === "143" ? "https://rpc2.monad.xyz" : chain.rpc, "--chain-id", id, "--port", port, "--auto-impersonate", "--retries", "8", "--compute-units-per-second", "120", "--silent"], { stdio: "inherit" }), serve = spawn(process.execPath, [__dirname + "/serve.js"], { env: { ...process.env, PORT: web }, stdio: "ignore" });
  let browser, failed, refused = "", step = "starting";
  const stop = () => { anvil.kill(); serve.kill(); }, late = setTimeout(() => { console.log(`FAIL ${chain.name}: no progress after 4 minutes, at: ${step}`); stop(); process.exit(1); }, 240000);
  try {
    const p = new ethers.JsonRpcProvider(rpc, Number(id), { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
    for (let i = 0; ; i++) try { await p.send("eth_blockNumber", []); break; } catch (e) { if (i > 60) throw e; await sleep(1000); }
    await p.send("anvil_setBalance", [me, ethers.toQuantity(10n ** 19n)]);
    // Asks for the receipt itself: ethers waits for a new block, and this copy makes none after the one with the transaction.
    const send = async (tx) => { const hash = await p.send("eth_sendTransaction", [{ from: me, ...tx }]); let r; for (let i = 0; i < 120 && !(r = await p.getTransactionReceipt(hash)); i++) await sleep(500); need(r, "a test transaction was not confirmed"); need(r.status === 1, "a test transaction failed"); return r; };

    browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), errors = [], sent = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/launch-${id}-${name}.png`, fullPage: true }); };
    await page.exposeFunction("ask", async (method, params) => {
      if (/^wallet_/.test(method)) return null;
      if (/accounts/i.test(method)) return [me];
      if (method === "eth_sendTransaction") sent.push(params[0]);
      try { return await p.send(method, params || []); } catch (e) { const failed = e.error?.message || e.message, data = e.error?.data ?? e.info?.error?.data; refused = `${method}: ${failed} ${JSON.stringify(data) || ""}`.slice(0, 600); return { failed, data }; }
    });
    await page.addInitScript((n) => { if (["8453", "4663"].includes(n)) localStorage.setItem("cw-main", n); window.ethereum = { on() {}, request: async ({ method, params }) => { console.log("wallet " + method); const x = await window.ask(method, params); if (x?.failed) throw Object.assign(new Error(x.failed), { code: 3, data: x.data }); return x; } }; }, id);
    step = "opening the page"; const url = `http://127.0.0.1:${web}/#launch`;
    const asked = [], fill = async () => { await page.fill("#l-name", "Garden Snail Test"); await page.fill("#l-symbol", "SNAIL"); await page.locator("#l-ok").check(); await page.locator("#l-go").click(); await page.locator("#pick[open] [data-ok]").or(page.locator("#l-hint:not(:empty)")).first().waitFor({ timeout: 120000 }); const why = await page.locator("#l-hint").innerText(); need(!why, why); };
    page.on("console", (m) => { if (m.text().startsWith("wallet ")) asked.push(m.text().slice(7)); });
    const join = async () => { await page.locator("#m-wallet").click(); await page.locator("#pick [data-w]").click(); await page.locator("#l-go", { hasText: "Review launch" }).waitFor({ timeout: 60000 }); };
    if (config.launch.send !== true) {
      // The page as it is released: a connected wallet can go through the whole form and gets nothing to sign or send.
      await page.route("**/api/launch", (r) => r.fulfill({ json: { open: [id] } }));
      step = "checking that nothing can be sent"; await page.goto(url); await page.getByText("Launches are not open yet. You can fill in").waitFor(); await join(); await fill();
      const ok = page.locator("#pick [data-ok]"); need(await ok.isDisabled() && /not open yet/.test(await ok.innerText()), "the launch button works while launches are off"); await shot("off");
      await ok.evaluate((b) => { b.disabled = false; b.click(); }); await sleep(3000);
      need(asked.length, "the wallet was never asked for anything, so this check proves nothing"); const bad = asked.filter((m) => /send|sign/i.test(m)); need(!bad.length && !sent.length, "the wallet was asked to " + bad); console.log(`ok   ${chain.name}: launches are off, the connected wallet got no signing or sending request`);
      await page.unroute("**/api/launch");
    } else await page.goto(url);
    // From here on, the test browser gets settings in which launches are on.
    await page.route("**/js/mainnet-config.js", (r) => r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(__dirname + "/../site/js/mainnet-config.js", "utf8").replace(/send: \w+, open: \[[^\]]*\], report: "[^"]*"/, `send: true, open: ["${id}"], report: "test@example.com"${process.env.OWNER ? ", preview: true" : ""}`).replace(/sendOn: \[[^\]]*\]/, `sendOn: ["${id}"]`) }));
    await page.route("**/api/launch", (r) => r.fulfill({ json: { open: [id] } }));
    await page.reload(); await join();
    step = "launching"; await page.fill("#l-name", "Cropwell"); await page.fill("#l-symbol", "crop"); await page.locator("#l-ok").check(); need(await page.locator("#l-go").isDisabled() && /existing coin/.test(await page.locator("#l-hint").innerText()), "a copied name was accepted");
    await page.fill("#l-name", "Garden Snail Test"); await page.fill("#l-symbol", "SNAIL"); await page.fill("#l-text", "A test of the launch page."); await page.fill("#l-x", "@snail_test");
    await page.setInputFiles("#l-file", { name: "a.png", mimeType: "image/png", buffer: await page.locator("header").first().screenshot() }); await page.locator("#l-card img").waitFor(); await page.locator('[data-cr="1000000"]').click(); await page.locator('[data-burn="1000000"]').click();
    await page.locator("#l-more").click(); await page.fill("#l-w0", friend); await page.fill('[data-p="0"]', "20"); if (chain.launch.adapter) await page.fill("#l-first", "0.05"); await shot("form");
    await page.locator("#l-go").click(); await page.locator("#pick[open] [data-ok]").or(page.locator("#l-hint:not(:empty)")).first().waitFor({ timeout: 120000 });
    const why = await page.locator("#l-hint").innerText(); need(!why, why); need(!sent.length, "something was sent before the confirmation"); await shot("check");
    await page.locator("#pick [data-ok]").click(); await page.locator("#l-claim").waitFor({ timeout: 120000 }); await shot("token");
    need(sent.length === 1 && sent[0].to.toLowerCase() === chain.launch.factory.toLowerCase() && BigInt(sent[0].value || 0) === (chain.launch.adapter ? 5n * 10n ** 16n : 0n), "an unexpected transaction was sent");

    const token = page.url().split("/").pop(), factory = new ethers.Contract(chain.launch.factory, K.FACTORY, p), hook = new ethers.Contract(chain.launch.hook, [...K.HOOK, "function poolManager() view returns (address)"], p), escrow = new ethers.Contract(chain.launch.escrow, K.ESCROW, p), rights = await factory.creatorRights(token), c = await hook.poolConfig(rights.poolId);
    need(rights.originalCreator === me && rights.creatorFeeRecipient === me && !rights.metadataEditable, "wrong creator settings"); need(c.integratorFeeRecipient === config.fee.recipient, "wrong project address");
    need(await page.locator(".bar img.face").count() === 1 && /A test of the launch page/.test(await page.locator("#mainnet").innerText()), "the picture or description is missing");
    const slots = await hook.poolFeeSlots(rights.poolId); need(slots.length === 2 && slots.some((s) => s.isCreator && s.weightBps === 8000n) && slots.some((s) => s.recipient === friend && s.admin === friend && s.weightBps === 2000n), "the creator's part is not shared as chosen");
    const kept = await new ethers.Contract(token, K.TOKEN, p).balanceOf(me); need(chain.launch.adapter ? kept > 0n : kept === 0n, "the first buy gave the wrong amount: " + kept);
    console.log(`ok   ${chain.name}: launched ${token}, the first buy gave ${ethers.formatEther(kept)} tokens`);

    // The pool's settings come from the event the pool manager sent at launch.
    step = "reading the pool"; const init = new ethers.Interface(["event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)"]), manager = await hook.poolManager();
    const e = (await p.getLogs({ address: manager, topics: [init.getEvent("Initialize").topicHash, rights.poolId], fromBlock: await p.getBlockNumber() })).map((l) => init.parseLog(l))[0].args, key = [e.currency0, e.currency1, e.fee, e.tickSpacing, e.hooks];
    await p.send("evm_increaseTime", [60]); await p.send("evm_mine", []);
    step = "adding the test swapper"; const tool = (await send({ data: "0x" + swapper.evm.bytecode.object + ethers.AbiCoder.defaultAbiCoder().encode(["address"], [manager]).slice(2) })).contractAddress, abi = new ethers.Interface(swapper.abi), held = new ethers.Contract(token, ["function balanceOf(address) view returns (uint256)"], p);
    const owed = async () => [await escrow.owed(me, own.address), await escrow.owed(config.fee.recipient, own.address), await escrow.owed(friend, own.address)], before = await owed(), one = own.dec === 18 ? 10n ** 17n : 100n * 10n ** BigInt(own.dec), first = key[0] === own.address, cashOf = async () => own.address === ethers.ZeroAddress ? p.getBalance(tool) : new ethers.Contract(own.address, K.TOKEN, p).balanceOf(tool);
    step = "buying"; const gone = () => escrow.owed(DEAD, token), burnt = await gone(); await p.send("anvil_setBalance", [tool, ethers.toQuantity(one * 10n ** BigInt(18 - own.dec))]); await send({ to: tool, data: abi.encodeFunctionData("go", [key, first, one]) });
    const bought = await held.balanceOf(tool), after = await owed(), got = after.map((x, i) => x - before[i]); need(bought > 0n, "the buy gave nothing");
    need(process.env.OWNER ? near(got[0], one * (cut.creator * 8n / 10n + cut.project) / RATE) : near(got[0], one * cut.creator * 8n / 10n / RATE) && near(got[2], one * cut.creator * 2n / 10n / RATE) && near(got[1], one * cut.project / RATE), `wrong split of the tax on a buy: ${got}`);
    console.log(`ok   ${chain.name}: a buy of ${fmt(one)} ${coin} paid the creator ${fmt(got[0])}, the shared wallet ${fmt(got[2])} and the project ${fmt(got[1])} ${coin}`);
    const ash = await gone() - burnt; need(about(ash, bought * cut.burn / (RATE - cut.burn)), `the buy burned ${ash} for ${bought} bought`); console.log(`ok   ${chain.name}: the buy burned ${ethers.formatEther(ash)} tokens of the ${ethers.formatEther(bought + ash)} it took from the pool`);
    step = "selling"; const cash = await cashOf(); await send({ to: tool, data: abi.encodeFunctionData("go", [key, !first, bought]) }); const paid = await cashOf() - cash, sold = (await owed()).map((x, i) => x - after[i]);
    need(paid > one * 92n / 100n, `selling returned only ${fmt(paid)} ${coin}`); need(process.env.OWNER ? about(sold[0], paid * (cut.creator * 8n / 10n + cut.project) / (RATE - cut.tax)) : about(sold[0], paid * cut.creator * 8n / 10n / (RATE - cut.tax)) && about(sold[1], paid * cut.project / (RATE - cut.tax)), `wrong split of the tax on a sell: ${sold}`);
    console.log(`ok   ${chain.name}: selling everything back returned ${fmt(paid)} ${coin}`);
    const all = await gone() - burnt - ash; need(about(all, bought * cut.burn / RATE), `the sale burned ${all} of ${bought}`); console.log(`ok   ${chain.name}: the sale burned ${ethers.formatEther(all)} tokens`);

    // The other pairs: a launch with the page's own code, then its token page. The trades above use the network's own coin only.
    for (const pair of process.env.OWNER ? [] : chain.pairs.slice(1)) {
      step = `launching against ${pair.sym}`; const w = { ethers, config, chain, runner: new ethers.JsonRpcSigner(p, me), me };
      const plan = await K.plan({ ...w, name: "Garden Snail Test", symbol: "SNAIL", creator: 1000000, now: (await p.getBlock("latest")).timestamp, pair }), tx = await K.prepare({ ...w, plan });
      await send({ to: tx.to, data: tx.data, value: ethers.toQuantity(tx.value), gas: ethers.toQuantity(tx.gasLimit) }); const t = await K.read({ ...w, token: plan.token });
      need(t && t.pair?.sym === pair.sym && t.earners.length === 1 && t.earners[0].address === me && K.percent(t.rates.project) === 1, "the token does not match what was chosen"); console.log(`ok   ${chain.name}: launched ${plan.token} against ${pair.sym}`);
    }

    step = "collecting the fees"; await page.reload(); await page.locator("#m-wallet").click(); await page.locator("#pick [data-w]").click(); await page.locator("#l-claim:enabled").click(); await page.locator("#m-log .ok").waitFor({ timeout: 60000 });
    need(sent.length === 2 && (await owed())[0] === 0n, "the creator's fees were not collected"); need(process.env.OWNER || (await owed())[1] > 0n, "the project's share is missing"); await shot("collected");
    console.log(`ok   ${chain.name}: the creator collected the fees`);
    need(!errors.length, "script error: " + errors[0]);
  } catch (e) { failed = e; } finally { clearTimeout(late); await browser?.close(); stop(); }
  if (failed) { console.log(`FAIL ${chain.name}, ${step}: ${failed.message}`); if (refused) console.log("     the last request the network refused was " + refused); process.exit(1); }
})();
