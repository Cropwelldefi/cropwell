// Asks the live site for real 0x quotes and runs the same checks the page runs before signing. Nothing is signed or sent.
const { ethers } = require("ethers"), config = require("../site/js/mainnet-config.js"), V = require("../site/js/mainnet-verify.js"), T = require("../site/js/mainnet-token.js");
const url = (process.env.SITE_URL || "https://cropwell-defi.netlify.app").replace(/\/$/, ""), taker = "0x1111111111111111111111111111111111111111", slip = 50;
const TRADES = [[8453, "ETH", "USDC", "0.002"], [8453, "USDC", "ETH", "5"], [8453, "USDC", "USDT", "5"], [8453, "ETH", "cbBTC", "0.002"], [8453, "wstETH", "ETH", "0.002"], [4663, "ETH", "USDG", "0.002"], [4663, "USDG", "ETH", "5"]];
// Staking tokens. A pull request is checked against the live site, which may not list them yet; scripts/try-stake.js covers that case.
if (!process.env.LIVE_FEE) TRADES.push([8453, "ETH", "cbETH", "0.002"], [8453, "rETH", "ETH", "0.002"]);
// Tokens a visitor could paste: read from the network by our own function, then quoted both ways like the listed ones.
const PASTED = [[8453, "DEGEN", "0x4ed4e862860bed51a9570b96d89af5e1b0efefed", "100"], [4663, "FRONG", "0x6245e67affa44a23077f0ea7f981a8dc743a0c47", "1000"]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase(), providers = {}, problems = [];
const check = async (name, f) => { try { console.log(`ok   ${name}: ${await f()}`); } catch (e) { problems.push(name); console.log(`FAIL ${name}: ${e.message.split("\n")[0]}`); } };
const ask = async (q) => { const r = await fetch(`${url}/api/swap?` + new URLSearchParams(q), { signal: AbortSignal.timeout(20000) }), x = await r.json().catch(() => ({ error: "not JSON" })); if (x.error) throw new Error(`HTTP ${r.status}, ${x.error}`); return x; };

(async () => {
  await check("swap service", async () => { if (!(await ask({ kind: "status" })).ready) throw new Error("closed: this release has no API key"); return "open"; });
  if (problems.length) process.exit(1);
  // A pull request that changes the fee is checked against the fee of the site that is live now. After a release, the fee must be this code's.
  if (process.env.LIVE_FEE) { const m = (await (await fetch(`${url}/js/mainnet-config.js`)).text()).match(/fee: \{ bps: (\d+), recipient: "(0x\w{40})" \}/); if (!m || m[2] !== config.fee.recipient) throw new Error("The live site's fee settings could not be read."); config.fee.bps = Number(m[1]); }
  for (const [id, c] of Object.entries(config.chains)) await check(`tokens on ${c.name}`, async () => {
    const p = providers[id] = new ethers.JsonRpcProvider(c.rpc, Number(id), { staticNetwork: true, batchMaxCount: 1 });
    if (await p.getCode(config.allowanceHolder) === "0x") throw new Error("no contract at 0x's approval address");
    const seen = [];
    for (const [k, t] of Object.entries(c.tokens)) if (k !== "ETH") {
      const at = new ethers.Contract(t.address, ["function decimals() view returns (uint8)", "function symbol() view returns (string)"], p), dec = Number(await at.decimals());
      if (dec !== t.dec) throw new Error(`${k} has ${dec} decimals, not ${t.dec}`);
      seen.push(`${k}=${await at.symbol()}`);
    }
    return seen.join(", ");
  });
  const read = (await import("../netlify/functions/swap.mjs")).default, found = {}, side = (id, k) => config.chains[id].tokens[k] || found[k];
  for (const [id, sym, address] of PASTED) await check(`pasted ${sym} on ${config.chains[id].name}`, async () => {
    const x = await (await read(new Request(`https://cropwell.invalid/api/swap?kind=token&chain=${id}&address=${address}`))).json(); if (x.error || x.symbol !== sym) throw new Error(JSON.stringify(x));
    found[address] = { address, dec: x.decimals }; return JSON.stringify(x);
  });
  const trades = [...TRADES, ...PASTED.filter(([, , a]) => found[a]).flatMap(([id, , a, n]) => [[id, "ETH", a, "0.002"], [id, a, "ETH", n]])];
  for (const [id, from, to, amount] of trades) await check(`${config.chains[id].name}, ${amount} ${from} to ${to}`, async () => {
    await sleep(1500);
    const sell = side(id, from), buy = side(id, to), tokens = { [from]: sell, [to]: buy }, feeToken = T.feeSide(from) === "to" ? buy : sell, a = ethers.parseUnits(amount, sell.dec);
    const q = await ask({ kind: "quote", chain: id, from, to, amount: a, slip, taker }), t = q.transaction || {};
    const zero = q.fees.zeroExFee, zeroToken = zero && Object.entries(tokens).find(([, x]) => same(x.address, zero.token));
    const facts = `receives ${ethers.formatUnits(q.buyAmount, buy.dec)}, at least ${ethers.formatUnits(q.minBuyAmount, buy.dec)}; project fee ${q.fees.integratorFee ? ethers.formatUnits(q.fees.integratorFee.amount, feeToken.dec) + " " + (feeToken === sell ? from : to) : "none"}; 0x fee ${zeroToken ? ethers.formatUnits(zero.amount, zeroToken[1].dec) + " " + zeroToken[0] : "none"}; network ${ethers.formatEther(q.totalNetworkFee || 0)} ETH; via ${q.sources.join(", ")}; call ${t.to} ${String(t.data).slice(0, 10)}`;
    try {
      const { settler } = V.checkQuote({ ethers, config, want: { sell: sell.address, buy: buy.address, amount: a, slippageBps: slip, taker, feeToken: feeToken.address }, quote: q });
      if (!await V.isGenuine({ ethers, config, provider: providers[id], settler })) throw new Error(`${settler} is not in 0x's registry`);
    } catch (e) { throw new Error(`${e.message} | ${facts} | ${String(t.data).slice(0, 1200)}`); }
    return facts;
  });
  // For information only: can 0x swap the newest tokens from Pons, where CWELL is planned? The hook is the one in Pons' current pools.
  try {
    const p = providers[4663], last = await p.getBlockNumber(), hook = "b496109611aafb4f4b3792fff19f7bc80e5d65cc", fresh = [];
    for (let to = last, n = 0; n < 12 && fresh.length < 3; n++, to -= 5000) for (const l of (await p.getLogs({ topics: [ethers.id("Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)")], fromBlock: to - 4999, toBlock: to })).reverse()) if (l.data.includes(hook) && fresh.length < 3) fresh.push("0x" + l.topics[3].slice(26));
    for (const a of ["0x2861f208e71ced7beab010457bf10f0c1ccc0e2d", ...fresh]) { await sleep(1500);
      const say = await ask({ kind: "price", chain: 4663, from: "ETH", to: a, amount: 2n * 10n ** 15n, slip }).then(async (q) => { await sleep(1500); const b = await ask({ kind: "price", chain: 4663, from: a, to: "ETH", amount: q.buyAmount, slip }); return `via ${q.sources.join(", ")}, and back for ${ethers.formatEther(b.buyAmount)} of 0.002 ETH`; }).catch((e) => "no: " + e.message);
      console.log(`info Pons token ${a}: ${say}`); }
  } catch (e) { console.log("info Pons tokens could not be looked up: " + e.message.slice(0, 200)); }
  if (problems.length) { console.log("\nProblems: " + problems.join("; ")); process.exit(1); }
})();
