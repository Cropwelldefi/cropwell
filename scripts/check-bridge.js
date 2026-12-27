// Asks the site for real bridge quotes and runs the same checks the page runs before signing. Nothing is signed or sent.
// SITE_URL: address to ask. WAIT_COMMIT: wait until that release or preview is online.
const { ethers } = require("ethers"), config = require("../site/js/mainnet-config.js"), B = require("../site/js/mainnet-route.js"), V = require("../site/js/mainnet-verify.js");
const url = (process.env.SITE_URL || "https://cropwell-defi.netlify.app").replace(/\/$/, ""), taker = "0x1111111111111111111111111111111111111111", problems = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = async (name, f) => { try { console.log(`ok   ${name}: ${await f()}`); } catch (e) { problems.push(name); console.log(`FAIL ${name}: ${e.message.slice(0, 6000)}`); } };
const { nets } = config.bridge, SOLANA = "999999999991", SOL = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", evm = Object.keys(nets).filter((id) => !nets[id].solana), usd = (id) => Object.keys(nets[id].tokens).filter((k) => nets[id].tokens[k].kind === "USD");
// About the same value of each coin, for a transfer of ordinary size.
const SOME = { ETH: "0.02", BNB: "0.08", AVAX: "3", POL: "300", USD: "50" }, some = (id, k) => SOME[nets[id].tokens[k].kind];
const TRANSFERS = [["8453", "ETH", "4663", "ETH", "0.002"], ["8453", "USDC", "4663", "USDG", "5"], ["4663", "ETH", "8453", "ETH", "0.5"], ["4663", "USDG", "8453", "USDC", "1000"], ["1", "ETH", "56", "BNB", "0.02"], ["56", "BNB", "1", "ETH", "0.08"], ["1", "USDT", "56", "USDT", "50"], ["56", "USDT", "1", "USDT", "50"], ["1", "ETH", SOLANA, "SOL", "0.02"], ["56", "BNB", SOLANA, "SOL", "0.08"], ["56", "USDT", SOLANA, "USDC", "50"],
  ...evm.flatMap((id) => { const hub = id === "8453" ? "1" : "8453", coin = B.coin(nets[id]); return [[id, coin, hub, "ETH", some(id, coin)], [id, usd(id)[0], hub, "USDC", "50"], [hub, "ETH", id, coin, "0.02"], [hub, "USDC", id, usd(id)[0], "50"]]; }), ["8453", "ETH", SOLANA, "SOL", "0.02"], ["8453", "USDC", SOLANA, "USDC", "50"]];

// The steps of a refused transaction, for finding out why.
const steps = (q) => { try { const data = new ethers.Interface([B.EXEC]).decodeFunctionData("exec", q.transaction.data).data; return [...new ethers.Interface(B.SETTLER).decodeFunctionData("execute", data).actions].join(" "); } catch (e) { return e.message; } };

(async () => {
  const until = Date.now() + 8 * 60000;
  if (process.env.WAIT_COMMIT) for (;;) {
    const at = await fetch(url + "/data/version.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({}));
    if (at.commit === process.env.WAIT_COMMIT) break;
    if (Date.now() > until) { console.log("FAIL the preview is not online"); process.exit(1); }
    await sleep(10000);
  }
  // --wait: only wait for the preview.
  if (process.argv.includes("--wait")) return;
  const providers = {};
  // Relay's own list of its deposit contracts.
  await check("Relay's list", async () => { const { chains } = await (await fetch("https://api.relay.link/chains")).json(); return evm.map((id) => { const c = chains.find((x) => String(x.id) === id); if (c?.protocol?.v2?.depository?.toLowerCase() !== B.depository(config, nets[id]).toLowerCase() || !c.depositEnabled) throw new Error(`${nets[id].name}: ${c?.protocol?.v2?.depository}, open: ${c?.depositEnabled}`); return nets[id].name; }).join(", ") + ": same addresses, open"; });
  for (const [id, c] of evm.map((id) => [id, nets[id]])) await check(`contracts on ${c.name}`, async () => {
    const p = providers[id] = new ethers.JsonRpcProvider(c.rpc, Number(id), { staticNetwork: true, batchMaxCount: 1 });
    if (await p.getCode(B.depository(config, c)) === "0x") throw new Error("Relay's deposit contract is missing");
    const at = new ethers.Contract(B.depository(config, c), ["function allocator() view returns (address)", "function owner() view returns (address)"], p), reg = new ethers.Contract(config.settlerRegistry, ["function ownerOf(uint256) view returns (address)"], p);
    for (const [k, t] of Object.entries(c.tokens)) if (t.address !== config.native) { const e = new ethers.Contract(t.address, ["function decimals() view returns (uint8)", "function symbol() view returns (string)"], p), dec = Number(await e.decimals()); if (dec !== t.dec) throw new Error(`${k} has ${dec} decimals`); console.log(`     ${k} on ${c.name}: ${await e.symbol()}, ${dec} decimals`); }
    return `Relay's deposit contract, allocator ${await at.allocator()}, owner ${await at.owner()}; 0x's bridge contract ${await reg.ownerOf(B.FEATURE)}`;
  });
  await check("price feeds", async () => {
    const out = []; for (const [kind, at] of Object.entries(config.bridge.feeds)) if (kind !== "rpc") { const f = new ethers.Contract(at, ["function description() view returns (string)", "function decimals() view returns (uint8)", "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"], providers[1]), r = await f.latestRoundData(), name = await f.description(); if (Number(await f.decimals()) !== 8 || !(name === `${kind} / USD` || (kind === "POL" && /^(POL|MATIC) \/ USD$/.test(name)))) throw new Error(`${kind}: ${name}`); out.push(`${name} ${Number(r[1]) / 1e8}, ${Math.round((Date.now() / 1000 - Number(r[3])) / 60)} min old`); }
    return out.join("; ");
  });
  for (const [address, wanted] of [[SOL, "wallet"], [nets[SOLANA].tokens.USDC.address, "other"], ["11111111111111111111111111111111", "other"]]) await check(`Solana address ${address}`, async () => { const x = await (await fetch(`${url}/api/swap?kind=bridge-account&address=${address}`)).json(); if (x.error || (wanted && x.account !== wanted)) throw new Error(JSON.stringify(x)); return x.account; });
  for (const [chain, from, dest, to, amount] of TRANSFERS) await check(`${amount} ${from}, ${nets[chain].name} to ${nets[dest].name}`, async () => {
    // The site takes 40 questions a minute from one address.
    await sleep(1600);
    const w = { chain, from, dest, to }, p = B.plan(config, w), a = ethers.parseUnits(amount, p.sell.dec), r = await fetch(`${url}/api/swap?` + new URLSearchParams({ kind: "bridge-quote", ...w, amount: a, taker, ...(p.there.solana && { recipient: SOL }) }), { signal: AbortSignal.timeout(20000) }), q = await r.json();
    if (q.error) throw new Error(`HTTP ${r.status}, ${q.error}`);
    let x; try { x = B.checkRoute({ ethers, config, want: { ...w, amount: a, taker }, quote: q }); } catch (e) { throw new Error(`${e.message} (out ${q.buyAmount}, minimum ${q.minBuyAmount}, buys ${q.buyToken}, prices ${JSON.stringify(q.usd)})\n     steps: ${steps(q)}`); }
    if (!await V.isGenuine({ ethers, config, provider: providers[chain], settler: x.settler, feature: B.FEATURE })) throw new Error(`${x.settler} is not in 0x's registry`);
    if (x.swapper && !await V.isGenuine({ ethers, config, provider: providers[chain], settler: x.swapper })) throw new Error(`${x.swapper} is not in 0x's registry of swap contracts`);
    return `${x.swapper ? "with a swap, " : ""}receives ${ethers.formatUnits(x.out, p.buy.dec)} ${to}, cost ${B.costPct(a, x.out, p.sell, p.buy, q.usd).toFixed(2)}%, project fee ${ethers.formatUnits(q.fees.integratorFee.amount, p.sell.dec)} ${from}, about ${q.seconds} s`;
  });
  if (problems.length) { console.log("\nProblems: " + problems.join("; ")); process.exit(1); }
})();
