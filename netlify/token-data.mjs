// Trading data and contract scans for the #tokens page. Only a network and token addresses are sent out, never anything about a visitor.
// DEX Screener: docs.dexscreener.com/api/reference. Its terms allow commercial use, but not passing the API on or competing with it,
// so this returns only the few numbers the page shows. Its paid boosts, profiles and ads are never read.
// Honeypot.is: docs.honeypot.is. It simulates a buy and a sell, on Base only of our two networks.
import live from "../site/js/mainnet-config.js";
import names from "../site/js/mainnet-token.js";
import rules from "../site/js/token-rules.js";
import token from "../src/token.json" with { type: "json" };

const DEX = "https://api.dexscreener.com", SLUG = { 8453: "base", 4663: "robinhood" }, SCANNED = { 8453: true };
const NONE = "0x0000000000000000000000000000000000000000", SHOWN = 40, BATCH = 30, MIN_POOL = 1000, MIN_TRADES = 20;
const get = async (url, ms = 6000) => { const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); };
const low = (a) => String(a).toLowerCase(), num = (x) => { const n = typeof x === "string" && x ? Number(x) : x; return typeof n === "number" && Number.isFinite(n) ? n : null; };
const count = (t) => { const buys = num(t?.buys), sells = num(t?.sells); return buys == null || sells == null ? null : { buys, sells }; };

// Keeps the numbers the page needs from one of DEX Screener's pools.
function pool(p, slug) {
  if (p?.chainId !== slug || !names.isAddress(p.baseToken?.address)) return null;
  const made = num(p.pairCreatedAt), id = /^0x[0-9a-fA-F]{40,64}$/.test(p.pairAddress) ? p.pairAddress : null;
  return id && { id, dex: names.clean(p.dexId, 24), quote: names.clean(p.quoteToken?.symbol, 12), price: num(p.priceUsd), change24: num(p.priceChange?.h24), liquidity: num(p.liquidity?.usd), volume24: num(p.volume?.h24),
    h24: count(p.txns?.h24), h6: count(p.txns?.h6), created: made && Math.round(made / 1000), base: low(p.baseToken.address), symbol: names.clean(p.baseToken.symbol, 16), name: names.clean(p.baseToken.name, 40) };
}
// One entry per token, with its largest pool. Buys and sells are counted for a pool's first token, so other pools are left out.
function largest(pools) {
  const out = new Map();
  for (const p of pools) if (p && (p.liquidity ?? -1) > (out.get(p.base)?.liquidity ?? -2)) out.set(p.base, p);
  return out;
}
const shape = (id, address, p, scan) => {
  const { base, symbol, name, ...rest } = p || {};
  return { address, symbol: symbol || "", name: name || "", lookalike: rules.lookalike(live.chains[id], token, id, address, symbol || ""), interest: rules.interest(token, id, address), pool: p ? rest : null, scan };
};
// Clanker's own contracts say whether a token was launched with a part for the project owner. All of its tokens end in "cccc".
const known = new Map();
async function launched(id, address) {
  const key = id + address, l = live.chains[id].launch; if (!l || !address.endsWith("cccc")) return null; if (known.has(key)) return known.get(key);
  const read = async (to, data) => { const r = await fetch(live.chains[id].rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }), signal: AbortSignal.timeout(4000) }); if (!r.ok) throw new Error("HTTP " + r.status); return (await r.json()).result || ""; };
  const word = (hex, n) => hex.slice(2 + n * 64, 66 + n * 64);
  try {
    // creatorRights(token) gives the pool as its 5th word; poolConfig(pool) gives the integrator, who gets that part, as its 15th.
    const pool = word(await read(l.factory, "0x39b372a1" + address.slice(2).padStart(64, "0")), 4); if (!/[1-9a-f]/.test(pool)) return null;
    const who = word(await read(l.hook, "0x0885f732" + pool), 14), ours = who.slice(24) === low(live.fee.recipient).slice(2) ? "launch" : null;
    if (known.size > 2000) known.clear(); known.set(key, ours); return ours;
  } catch (e) { console.error("launched", id, String(e?.message).slice(0, 60)); return null; }
}
const withInterest = async (id, t) => ({ ...t, interest: t.interest || await launched(id, t.address) });
const hidden = (id, address) => (live.launch?.hidden || []).some((a) => low(a) === `${id}:${address}`);

/* ---------- contract scans ---------- */
const kept = new Map(), KEEP = 3600;   // an answer is reused for an hour while this function stays loaded
async function honeypot(id, address) {
  const x = await get(`https://api.honeypot.is/v2/IsHoneypot?chainID=${id}&address=${address}`), now = Math.floor(Date.now() / 1000);
  // Without a finished simulation nothing is known about selling.
  if (x.simulationSuccess !== true || typeof x.honeypotResult?.isHoneypot !== "boolean") return null;
  const tax = (n) => num(n) == null || n < 0 ? null : Math.round(Math.min(100, n) * 100), c = x.contractCode || {};
  return { by: "Honeypot.is", at: now, flags: [...(x.honeypotResult.isHoneypot ? ["honeypot"] : []), ...(c.isProxy === true ? ["upgradable"] : []), ...(c.openSource === false ? ["closed_source"] : [])], buyTax: tax(x.simulationResult?.buyTax), sellTax: tax(x.simulationResult?.sellTax) };
}
async function goplus(id, address) {
  const x = await get(`https://api.gopluslabs.io/api/v1/token_security/${id}?contract_addresses=${address}`), s = names.scan(x?.result?.[address]);
  return s && { by: "GoPlus", at: Math.floor(Date.now() / 1000), ...s };
}
async function scan(id, address) {
  const key = id + address, was = kept.get(key), now = Date.now() / 1000; if (was && now - was.read < KEEP) return was.scan;
  const read = SCANNED[id] ? honeypot : rules.goplus ? goplus : null; if (!read) return null;
  try { const s = await read(id, address); if (kept.size > 2000) kept.clear(); kept.set(key, { read: now, scan: s }); return s; } catch (e) { console.error("scan", id, String(e?.message).slice(0, 60)); return null; }
}
// Runs a few at a time, to stay polite to free services.
async function each(list, f, many = 8) { const out = []; let i = 0; await Promise.all(Array.from({ length: many }, async () => { while (i < list.length) { const n = i++; out[n] = await f(list[n]); } })); return out; }

/* ---------- the list ---------- */
// DEX Screener has no list of all tokens on a network. This gathers the pools it returns for the main assets, and its trending categories.
let trend = { read: 0, pools: [] };
async function trending() {
  const now = Date.now() / 1000; if (now - trend.read < 600) return trend.pools;
  const list = await get(DEX + "/metas/trending/v1"), slugs = (Array.isArray(list) ? list : []).map((m) => m?.slug).filter((s) => /^[\w-]{1,60}$/.test(s)).slice(0, 10);
  const got = await each(slugs, (s) => get(`${DEX}/metas/meta/v1/${s}`).then((x) => x?.pairs || [], () => []), 5);
  trend = { read: now, pools: got.flat() }; return trend.pools;
}
export async function list(id) {
  const slug = SLUG[id], chain = live.chains[id], skip = new Set(Object.values(chain.tokens).map((t) => low(t.address)).concat(NONE));
  const anchors = [...new Set([...skip].filter((a) => a !== low(live.native)))];
  const main = await Promise.allSettled(anchors.map((a) => get(`${DEX}/token-pairs/v1/${slug}/${a}`)));
  if (main.every((g) => g.status === "rejected")) throw new Error("dexscreener " + main[0].reason?.message);
  const more = await trending().catch(() => []), found = [...main.flatMap((g) => Array.isArray(g.value) ? g.value : []), ...more].map((p) => pool(p, slug)).filter(Boolean);
  const active = (p) => !skip.has(p.base) && !hidden(id, p.base) && p.liquidity >= MIN_POOL && rules.sum(p.h24) >= MIN_TRADES, byVolume = (a, b) => (b.volume24 || 0) - (a.volume24 || 0);
  const first = [...largest(found.filter(active)).values()].sort(byVolume).slice(0, SHOWN);
  // Read these tokens again by address, because a larger pool may exist than the one found above.
  const again = [];
  for (let i = 0; i < first.length; i += BATCH) again.push(get(`${DEX}/tokens/v1/${slug}/${first.slice(i, i + BATCH).map((p) => p.base).join(",")}`).catch(() => []));
  const wanted = new Set(first.map((p) => p.base)), all = [...first, ...(await Promise.all(again)).flat().map((p) => pool(p, slug)).filter((p) => p && wanted.has(p.base))];
  const chosen = [...largest(all).values()].sort(byVolume);
  return { at: Math.floor(Date.now() / 1000), chain: Number(id), scanned: !!SCANNED[id] || rules.goplus, tokens: await each(chosen, async (p) => withInterest(id, shape(id, p.base, p, await scan(id, p.base)))) };
}
// One token by address, with the same rules. Null when DEX Screener knows no pool for it.
export async function one(id, address) {
  const slug = SLUG[id], x = await get(`${DEX}/token-pairs/v1/${slug}/${address}`), p = largest((Array.isArray(x) ? x : []).map((y) => pool(y, slug)).filter((y) => y?.base === address)).get(address);
  return { at: Math.floor(Date.now() / 1000), chain: Number(id), scanned: !!SCANNED[id] || rules.goplus, token: await withInterest(id, shape(id, address, p, await scan(id, address))) };
}
export const chains = Object.keys(SLUG);
