// The #tokens page: the status rules, and what the function keeps from its sources. No network is used; the numbers here are examples.
const test = require("node:test"), assert = require("node:assert"), R = require("../site/js/token-rules.js"), T = require("../site/js/mainnet-token.js"), live = require("../site/js/mainnet-config.js"), own = require("../src/token.json");
const NOW = 1798330000, A = "0x" + "aa".repeat(20), B = "0x" + "bb".repeat(20), QUOTE = live.chains[8453].tokens.USDC.address, bad = (f) => T.level(f) === "bad";
const pool = (o) => ({ liquidity: 100000, change24: 5, created: NOW - 86400 * 90, h24: { buys: 700, sells: 300 }, h6: { buys: 70, sells: 30 }, ...o }), scan = { flags: [], buyTax: 0, sellTax: 0 };
const rate = (p, t) => { const r = R.rate({ scan, pool: p && pool(p), ...t }, NOW, bad); return [r.status, r.reasons.map(([k]) => k).join()]; };

test("pressure needs buys or sales, the last hours and the price to agree", () => {
  assert.equal(rate({})[0], "buying"); assert.equal(rate({ h24: { buys: 600, sells: 400 }, h6: { buys: 55, sells: 45 } })[0], "buying");
  assert.equal(rate({ h24: { buys: 599, sells: 401 } })[0], "mixed"); assert.equal(rate({ h6: { buys: 54, sells: 46 } })[0], "mixed"); assert.equal(rate({ change24: 0 })[0], "mixed");
  const down = { h24: { buys: 400, sells: 600 }, h6: { buys: 45, sells: 55 }, change24: -3 }; assert.equal(rate(down)[0], "selling"); assert.equal(rate({ ...down, change24: 3 })[0], "mixed");
});
test("too little data is never turned into a status", () => {
  assert.deepEqual(rate(null, { pool: null }), ["unknown", "no_pool"]);
  for (const [o, why] of [[{ liquidity: 24999 }, "small_pool"], [{ liquidity: null }, "no_liquidity"], [{ h24: { buys: 59, sells: 40 } }, "few_trades"], [{ h24: null }, "few_trades"], [{ h6: { buys: 10, sells: 9 } }, "few_trades6"], [{ h6: null }, "few_trades6"], [{ change24: null }, "no_change"]]) assert.deepEqual(rate(o), ["unknown", why]);
});
test("one warning sign outweighs any buying", () => {
  for (const [o, why] of [[{ liquidity: 4999 }, "thin"], [{ liquidity: 99999, created: NOW - 3600 }, "new_small"], [{ change24: -80 }, "crash"]]) assert.deepEqual(rate(o), ["risk", why]);
  assert.equal(rate({ liquidity: 100000, created: NOW - 3600 })[0], "buying"); assert.equal(rate({ h24: { buys: 49, sells: 0 } })[1], "few_trades");
  const oneWay = { h24: { buys: 960, sells: 40 } }; assert.deepEqual(rate(oneWay, { scan: null }), ["risk", "no_sells"]);
  assert.deepEqual(rate(oneWay, { scan: { flags: ["honeypot"] } }), ["risk", "honeypot,no_sells"]); assert.deepEqual(rate(oneWay, { scan: { flags: [], sellTax: 1001 } }), ["risk", "sellTax,no_sells"]); assert.deepEqual(rate({}, { lookalike: true }), ["risk", "lookalike"]);
  const r = R.rate({ scan: { flags: ["upgradable"], sellTax: 1000 }, pool: pool() }, NOW, bad); assert.equal(r.status, "buying"); assert.deepEqual(r.notes, [["upgradable"], ["sellTax", 10]]);
  assert.deepEqual(R.rate({ scan: null, pool: pool() }, NOW, bad).notes, [["unscanned"]]);
});
test("sources that contradict each other give no status, as with real tokens a scan got wrong", () => {
  for (const s of [{ flags: ["honeypot"], sellTax: 0 }, { flags: ["honeypot", "closed_source"], sellTax: 10000 }]) assert.deepEqual(rate({}, { scan: s }), ["unknown", "disagree"]);
  assert.deepEqual(rate({ h24: { buys: 1960, sells: 40 } }), ["unknown", "lopsided"]);   // a scan sold it, so holders can sell
  assert.equal(rate({ liquidity: 100 }, { scan: { flags: ["honeypot"] } })[0], "risk"); assert.deepEqual(rate(null, { pool: null, scan: { flags: ["honeypot"] } }), ["risk", "honeypot"]);
});
test("borrowed names are caught, and CWELL gets no better treatment", () => {
  const cwell = { address: A, chainId: 4663 }, c = live.chains[8453], look = (...a) => R.lookalike(c, cwell, ...a);
  assert.ok(look(8453, B, "usdc")); assert.ok(!look(8453, QUOTE.toLowerCase(), "USDC")); assert.ok(look(8453, B, "CWELL")); assert.ok(look(8453, A, "CWELL")); assert.ok(!look(4663, A, "CWELL")); assert.ok(R.lookalike(c, { address: "" }, 4663, A, "CWELL"));
  assert.equal(R.interest(cwell, "4663", A), "cwell"); assert.equal(R.interest(cwell, "4663", B), null); assert.equal(R.interest({ address: "" }, 4663, ""), null);
  assert.deepEqual(rate({}, { interest: "cwell" }), rate({})); assert.deepEqual(rate({ liquidity: 100 }, { interest: "cwell" }), ["risk", "thin"]);
});
test("GoPlus stays off until it has agreed in writing", () => assert.equal(R.goplus, false));

const pair = (base, liq, o) => ({ chainId: "base", dexId: "uniswap", pairAddress: "0x" + String(liq).padStart(40, "0"), baseToken: { address: base, symbol: "AB<b>", name: "Alpha" }, quoteToken: { symbol: "USDC" }, priceUsd: "0.5", txns: { h24: { buys: 30, sells: 20 }, h6: { buys: 3, sells: 2 } }, volume: { h24: liq }, priceChange: { h24: 1 }, liquidity: { usd: liq }, pairCreatedAt: NOW * 1000, info: { imageUrl: "x" }, ...o });
const sim = { simulationSuccess: true, honeypotResult: { isHoneypot: false }, simulationResult: { buyTax: 0, sellTax: 2.5 }, contractCode: { openSource: false, isProxy: false } };
async function serve(t, answer) { const real = globalThis.fetch, asked = []; t.after(() => { globalThis.fetch = real; }); t.mock.method(console, "error", () => {}); globalThis.fetch = async (u) => { asked.push(u); const x = answer(u); return x === undefined ? new Response("{}", { status: 500 }) : Response.json(x); }; return asked; }

test("the list: largest pool per token, no main assets, no paid promotion, no GoPlus", async (t) => {
  const asked = await serve(t, (u) => u.includes("honeypot") ? sim : u.includes("/token-pairs/") ? [pair(A, 5000), pair(QUOTE, 9e6), pair(B, 900), pair("0xbad", 9000), pair(A, 7000, { chainId: "solana" })] : u.includes("/tokens/v1/") ? [pair(A, 8000)] : u.endsWith("/metas/trending/v1") ? [{ slug: "ai" }, { slug: "../x" }] : u.endsWith("/ai") ? { pairs: [pair(A, 6000)] } : undefined);
  const { default: handler } = await import("../netlify/functions/tokens.mjs"), r = await handler(new Request("https://x.test/api/tokens?chain=8453")), x = await r.json();
  assert.equal(x.tokens.length, 1); const [k] = x.tokens; assert.deepEqual([k.address, k.pool.liquidity, k.symbol, k.pool.price, k.pool.created], [A, 8000, "ABb", 0.5, NOW]);
  assert.deepEqual([k.scan.by, k.scan.flags, k.scan.sellTax], ["Honeypot.is", ["closed_source"], 250]); assert.ok(!JSON.stringify(x).includes("imageUrl"));
  assert.ok(asked.every((u) => /^https:\/\/(api\.dexscreener\.com\/(token-pairs|tokens|metas)\/|api\.honeypot\.is\/v2\/IsHoneypot\?)/.test(u)) && !asked.some((u) => u.includes("..")));
  assert.match(r.headers.get("netlify-cdn-cache-control"), /max-age=300/); assert.equal(r.headers.get("netlify-vary"), "query=chain");
  for (const c of ["1", "__proto__", ""]) assert.equal((await handler(new Request("https://x.test/api/tokens?chain=" + c))).status, 400);
});
test("when the source is down the list says so, and is kept only briefly", async (t) => {
  await serve(t, () => undefined); const { default: handler } = await import("../netlify/functions/tokens.mjs"), r = await handler(new Request("https://x.test/api/tokens?chain=4663")); assert.equal(r.status, 502); assert.match(r.headers.get("netlify-cdn-cache-control"), /max-age=20/);
});
test("one token by address, and an unfinished simulation counts as no scan", async (t) => {
  const asked = await serve(t, (u) => u.includes("honeypot") ? { ...sim, simulationSuccess: false } : [pair(B, 5000), pair(A, 9000), pair(B, 7000)]), { default: swap } = await import("../netlify/functions/swap.mjs");
  const ask = async (q) => { const r = await swap(new Request("https://x.test/api/swap?" + new URLSearchParams({ kind: "check", chain: "8453", address: B, ...q }))); return [r.status, await r.json()]; };
  const [status, x] = await ask(); assert.equal(status, 200); assert.equal(x.token.pool.liquidity, 7000); assert.equal(x.token.scan, null);
  asked.length = 0; const [, y] = await ask({ chain: "4663" }); assert.equal(y.scanned, false); assert.equal(y.token.pool, null); assert.equal(asked.length, 1);
  asked.length = 0; for (const q of [{ chain: "1" }, { address: "0x1" }]) assert.equal((await ask(q))[0], 400); assert.equal(asked.length, 0);
});
test("a token launched through Cropwell is marked by reading Clanker's contracts, whatever happens to that read", async (t) => {
  const live = (await import("../site/js/mainnet-config.js")).default, ethers = require("../protocol/node_modules/ethers"), K = require("../site/js/mainnet-launch.js"), { one } = await import("../netlify/token-data.mjs"), real = globalThis.fetch, z = ethers.ZeroAddress, pid = "0x" + "cd".repeat(32);
  const F = new ethers.Interface(K.FACTORY), H = new ethers.Interface(K.HOOK); t.after(() => { globalThis.fetch = real; }); t.mock.method(console, "error", () => {});
  const ask = async (address, integrator) => {
    globalThis.fetch = async (u, init) => {
      if (u !== live.chains[8453].rpc) return Response.json([]);
      const { to, data } = JSON.parse(init.body).params[0], factory = to === live.chains[8453].launch.factory; if (!integrator) return new Response("busy", { status: 429 });
      if (factory) assert.equal(F.parseTransaction({ data }).args[0].toLowerCase(), address); else assert.equal(H.parseTransaction({ data }).args[0], pid);
      return Response.json({ result: factory ? F.encodeFunctionResult("creatorRights", [[z, z, z, z, pid, false]]) : H.encodeFunctionResult("poolConfig", [true, false, address, z, z, z, [0, 0, 0, z], [0, 0], 1, true, integrator, z, [0, 0, 0, 0, 0, 0, 0n]]) });
    };
    return (await one("8453", address)).token.interest;
  };
  assert.equal(await ask("0x" + "1".repeat(36) + "cccc", live.fee.recipient), "launch"); assert.equal(await ask("0x" + "2".repeat(36) + "cccc", "0x" + "9".repeat(40)), null);
  assert.equal(await ask("0x" + "3".repeat(36) + "cccc", null), null); assert.equal(await ask("0x" + "4".repeat(40), live.fee.recipient), null);
});
