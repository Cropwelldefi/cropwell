// Asks the live site for prices of tokens recently launched with Clanker v5, both ways. Shows whether "Buy or sell on Swap" can work for launched tokens.
// Nothing is signed or sent. New tokens often have no trades, so this reports and never fails the build. Usage: node scripts/check-launched.js 8453
const { ethers } = require("ethers"), config = require("../site/js/mainnet-config.js"), K = require("../site/js/mainnet-launch.js");
const id = process.argv[2], chain = config.chains[id], url = (process.env.SITE_URL || "https://cropwell-defi.netlify.app").replace(/\/$/, ""), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const price = async (q) => { try { const x = await (await fetch(`${url}/api/swap?` + new URLSearchParams({ kind: "price", chain: id, slip: "300", ...q }), { signal: AbortSignal.timeout(15000) })).json(); return x; } catch (e) { return { error: e.message }; } };

// The public network connection can refuse for minutes when it is busy.
setTimeout(() => { console.log("info stopped after 90 seconds"); process.exit(); }, 90000).unref();
(async () => {
  const p = new ethers.JsonRpcProvider(chain.rpc, Number(id), { staticNetwork: true, batchMaxCount: 1 }), f = new ethers.Interface(K.FACTORY), top = await p.getBlockNumber(), found = [];
  const span = id === "8453" ? 2000 : 10000;
  for (let to = top - 100; to > top - span * 20 && found.length < 5; to -= span) {
    const logs = await p.getLogs({ address: chain.launch.factory, topics: [f.getEvent("Launched").topicHash], fromBlock: to - span + 1, toBlock: to });
    found.push(...logs.reverse().map((l) => f.parseLog(l).args).filter((a) => a.quoteToken === ethers.ZeroAddress).map((a) => a.token)); await sleep(300);
  }
  for (const token of found.slice(0, 5)) {
    const t = token.toLowerCase(), buy = await price({ from: "ETH", to: t, amount: "1000000000000000" }); await sleep(1200);
    const sell = buy.error ? null : await price({ from: t, to: "ETH", amount: String(BigInt(buy.buyAmount || buy.buy || 10n ** 18n) / 2n) }); await sleep(1200);
    console.log(`info ${chain.name} ${token}: buy ${JSON.stringify(buy).slice(0, 260)} | sell ${JSON.stringify(sell).slice(0, 260)}`);
  }
  if (!found.length) console.log(`info ${chain.name}: no recent launch in ETH found`);
})().catch((e) => console.log("info stopped: " + e.message.slice(0, 200))).finally(() => process.exit());
