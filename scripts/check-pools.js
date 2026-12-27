// Reads the liquidity pools on mainnet, and their past fees from DEX Screener, and fails if they differ from what the site says. Nothing is signed or sent.
const { ethers } = require("ethers"), config = require("../site/js/mainnet-config.js"), Lp = require("../site/js/mainnet-lp.js");
const problems = [];
(async () => {
  const { read } = await import("../netlify/functions/pools.mjs");
  for (const [id, chain] of Object.entries(config.chains)) {
    const past = chain.lp && await read(id).catch((e) => { problems.push("past fees on " + chain.name); console.log(`FAIL past fees on ${chain.name}: ${e.message}`); return null; });
    const runner = new ethers.JsonRpcProvider(chain.rpc, Number(id), { staticNetwork: true, batchMaxCount: 1 });
    if (chain.lp) for (const pool of chain.lp.pools) {
      const name = `ETH/${pool.token} ${pool.fee / 10000}% on ${chain.name}`;
      try {
        const s = await Lp.read({ ethers, chain, runner, pool }), token = (a) => new ethers.Contract(a, Lp.TOKEN, runner).balanceOf(pool.address), label = await new ethers.Contract(Lp.meta(chain, pool.token).address, ["function symbol() view returns (string)"], runner).symbol(), [a, b] = await Promise.all(s.tokens.map(token)), dec = [18, Lp.meta(chain, pool.token).dec], show = (x, i) => ethers.formatUnits(x, dec[i === s.ethIs ? 0 : 1]);
        if (label.toLowerCase() !== pool.token.toLowerCase()) throw new Error(`the contract calls itself ${label}`);
        if (Math.abs(s.uniswapPct / 100 - Lp.keeps(pool.fee)) > 1e-9) throw new Error(`Uniswap keeps ${s.uniswapPct}%, but the page counts with ${100 * Lp.keeps(pool.fee)}%`);
        const day = past?.pools[pool.address.toLowerCase()], apr = day && Lp.feeApr({ ...day, fee: pool.fee, feeBps: config.lpFeeBps }); if (past && apr == null) throw new Error("DEX Screener has no trading data for it");
        if (day) console.log(`     past day: $${Math.round(day.volume)} traded, $${Math.round(day.money)} in the pool, fees as a yearly rate ${(100 * apr).toFixed(1)}%`);
        console.log(`ok   ${name}: Uniswap's own pool, holds ${show(a, 0)} and ${show(b, 1)}, Uniswap keeps ${s.uniswapPct.toFixed(1)}% of the fee, tick ${s.tick}, ten-minute average ${s.average?.toFixed(1) ?? "not kept"}`);
      } catch (e) { problems.push(name); console.log(`FAIL ${name}: ${e.why || e.message.split("\n")[0]}`); }
    }
  }
  if (problems.length) { console.log("\nProblems: " + problems.join("; ")); process.exit(1); }
})();
