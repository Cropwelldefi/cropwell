// Uses the real Launch page against a local copy of each mainnet (an anvil fork): launch, a buy, a sell, collecting the creator's fees.
// No real funds and no keys. The switch launch.send is off in the settings: this first checks that nothing can be sent then, and turns it on inside the test browser only.
// Needs a built site and anvil (getfoundry.sh). Usage: node scripts/try-launch.js 8453
const { spawn } = require("child_process"), fs = require("fs"), { ethers } = require("ethers"), { chromium } = require("playwright"), config = require("../site/js/mainnet-config.js"), K = require("../site/js/mainnet-launch.js");
const id = process.argv[2], chain = config.chains[id], me = process.env.OWNER ? config.fee.recipient : ethers.getAddress("0x00000000000000000000000000000000c0ffee02"), port = 8700 + Number(id) % 97, web = port + 200, rpc = `http://127.0.0.1:${port}`, solc = require("../protocol/node_modules/solc");
const cut = K.split(K.terms(config.launch, 1000000)), RATE = 10n ** 24n, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), need = (ok, why) => { if (!ok) throw new Error(why); }, near = (a, b) => a * 1000n >= b * 998n && a * 998n <= b * 1000n;

(async () => {
  const out = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources: { "T.sol": { content: fs.readFileSync(__dirname + "/TestSwapper.sol", "utf8") } }, settings: { evmVersion: "cancun", optimizer: { enabled: true }, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } } }))), swapper = out.contracts?.["T.sol"]?.TestSwapper;
  if (!swapper) { console.log(JSON.stringify(out.errors)); process.exit(1); }
  const anvil = spawn("anvil", ["--fork-url", chain.rpc, "--chain-id", id, "--port", port, "--auto-impersonate", "--retries", "8", "--compute-units-per-second", "120", "--silent"], { stdio: "inherit" }), serve = spawn(process.execPath, [__dirname + "/serve.js"], { env: { ...process.env, PORT: web }, stdio: "ignore" });
  let browser, failed, step = "starting";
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
      try { return await p.send(method, params || []); } catch (e) { return { failed: e.error?.message || e.message, data: e.error?.data ?? e.info?.error?.data }; }
    });
    await page.addInitScript((n) => { localStorage.setItem("cw-main", n); window.ethereum = { on() {}, request: async ({ method, params }) => { console.log("wallet " + method); const x = await window.ask(method, params); if (x?.failed) throw Object.assign(new Error(x.failed), { code: 3, data: x.data }); return x; } }; }, id);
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
    await page.route("**/js/mainnet-config.js", (r) => r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(__dirname + "/../site/js/mainnet-config.js", "utf8").replace(/send: \w+, open: \[[^\]]*\], report: "[^"]*"/, `send: true, open: ["${id}"], report: "test@example.com"${process.env.OWNER ? ", preview: true" : ""}`) }));
    await page.route("**/api/launch", (r) => r.fulfill({ json: { open: [id] } }));
    await page.reload(); await join();
    step = "launching"; await page.fill("#l-name", "Cropwell"); await page.fill("#l-symbol", "crop"); await page.locator("#l-ok").check(); need(await page.locator("#l-go").isDisabled() && /existing coin/.test(await page.locator("#l-hint").innerText()), "a copied name was accepted");
    await page.fill("#l-name", "Garden Snail Test"); await page.fill("#l-symbol", "SNAIL"); await page.fill("#l-text", "A test of the launch page."); await page.fill("#l-x", "@snail_test");
    await page.setInputFiles("#l-file", { name: "a.png", mimeType: "image/png", buffer: await page.locator("header").first().screenshot() }); await page.locator("#l-card img").waitFor(); await page.locator('[data-cr="1000000"]').click(); await shot("form");
    await page.locator("#l-go").click(); await page.locator("#pick[open] [data-ok]").or(page.locator("#l-hint:not(:empty)")).first().waitFor({ timeout: 120000 });
    const why = await page.locator("#l-hint").innerText(); need(!why, why); need(!sent.length, "something was sent before the confirmation"); await shot("check");
    await page.locator("#pick [data-ok]").click(); await page.locator("#l-claim").waitFor({ timeout: 120000 }); await shot("token");
    need(sent.length === 1 && sent[0].to.toLowerCase() === chain.launch.factory.toLowerCase(), "an unexpected transaction was sent");

    const token = page.url().split("/").pop(), factory = new ethers.Contract(chain.launch.factory, K.FACTORY, p), hook = new ethers.Contract(chain.launch.hook, [...K.HOOK, "function poolManager() view returns (address)"], p), escrow = new ethers.Contract(chain.launch.escrow, K.ESCROW, p), rights = await factory.creatorRights(token), c = await hook.poolConfig(rights.poolId);
    need(rights.originalCreator === me && rights.creatorFeeRecipient === me && !rights.metadataEditable, "wrong creator settings"); need(c.integratorFeeRecipient === config.fee.recipient, "wrong project address");
    need(await page.locator(".bar img.face").count() === 1 && /A test of the launch page/.test(await page.locator("#mainnet").innerText()), "the picture or description is missing");
    console.log(`ok   ${chain.name}: launched ${token}`);

    // The pool's settings come from the event the pool manager sent at launch.
    step = "reading the pool"; const init = new ethers.Interface(["event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)"]), manager = await hook.poolManager();
    const e = (await p.getLogs({ address: manager, topics: [init.getEvent("Initialize").topicHash, rights.poolId], fromBlock: await p.getBlockNumber() })).map((l) => init.parseLog(l))[0].args, key = [e.currency0, e.currency1, e.fee, e.tickSpacing, e.hooks];
    await p.send("evm_increaseTime", [60]); await p.send("evm_mine", []);
    step = "adding the test swapper"; const tool = (await send({ data: "0x" + swapper.evm.bytecode.object + ethers.AbiCoder.defaultAbiCoder().encode(["address"], [manager]).slice(2) })).contractAddress, abi = new ethers.Interface(swapper.abi), held = new ethers.Contract(token, ["function balanceOf(address) view returns (uint256)"], p);
    const owed = async () => [await escrow.owed(me, ethers.ZeroAddress), await escrow.owed(config.fee.recipient, ethers.ZeroAddress)], before = await owed(), one = 10n ** 17n;
    step = "buying"; await p.send("anvil_setBalance", [tool, ethers.toQuantity(one)]); await send({ to: tool, data: abi.encodeFunctionData("go", [key, true, one]) });
    const bought = await held.balanceOf(tool), after = await owed(), got = after.map((x, i) => x - before[i]); need(bought > 0n, "the buy gave nothing");
    need(process.env.OWNER ? near(got[0], one * (cut.creator + cut.project) / RATE) : near(got[0], one * cut.creator / RATE) && near(got[1], one * cut.project / RATE), `wrong split of the tax on a buy: ${got}`);
    console.log(`ok   ${chain.name}: a buy of 0.1 ETH paid the creator ${ethers.formatEther(got[0])} and the project ${ethers.formatEther(got[1])} ETH`);
    step = "selling"; const cash = await p.getBalance(tool); await send({ to: tool, data: abi.encodeFunctionData("go", [key, false, bought]) }); const paid = await p.getBalance(tool) - cash, sold = (await owed()).map((x, i) => x - after[i]);
    need(paid > one * 95n / 100n, `selling returned only ${ethers.formatEther(paid)} ETH`); need(process.env.OWNER ? near(sold[0], paid * (cut.creator + cut.project) / (RATE - cut.tax)) : near(sold[0], paid * cut.creator / (RATE - cut.tax)) && near(sold[1], paid * cut.project / (RATE - cut.tax)), `wrong split of the tax on a sell: ${sold}`);
    console.log(`ok   ${chain.name}: selling everything back returned ${ethers.formatEther(paid)} ETH`);

    step = "collecting the fees"; await page.reload(); await page.locator("#m-wallet").click(); await page.locator("#pick [data-w]").click(); await page.locator("#l-claim:enabled").click(); await page.locator("#m-log .ok").waitFor({ timeout: 60000 });
    need(sent.length === 2 && (await owed())[0] === 0n, "the creator's fees were not collected"); need(process.env.OWNER || (await owed())[1] > 0n, "the project's share is missing"); await shot("collected");
    console.log(`ok   ${chain.name}: the creator collected the fees`);
    need(!errors.length, "script error: " + errors[0]);
  } catch (e) { failed = e; } finally { clearTimeout(late); await browser?.close(); stop(); }
  if (failed) { console.log(`FAIL ${chain.name}, ${step}: ${failed.message}`); process.exit(1); }
})();
