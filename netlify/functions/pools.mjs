// Yesterday's trading in the pools on the Liquidity page, for its table of past fees.
// Source: DEX Screener (docs.dexscreener.com/api/reference). Its terms allow commercial use, but not passing the API on,
// so this returns only two numbers per listed pool. Nothing about a visitor is sent out.
import live from "../../site/js/mainnet-config.js";

const SLUG = { 8453: "base", 4663: "robinhood" }, BATCH = 30;
const low = (a) => String(a).toLowerCase(), num = (x) => typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null;

export async function read(id) {
  const slug = SLUG[id], ours = live.chains[id].lp.pools.map((p) => low(p.address)), out = {};
  for (let i = 0; i < ours.length; i += BATCH) {
    const r = await fetch(`https://api.dexscreener.com/latest/dex/pairs/${slug}/${ours.slice(i, i + BATCH).join(",")}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    for (const p of (await r.json()).pairs || []) if (p?.chainId === slug && ours.includes(low(p.pairAddress))) out[low(p.pairAddress)] = { volume: num(p.volume?.h24), money: num(p.liquidity?.usd) };
  }
  if (!Object.keys(out).length) throw new Error("no pools");
  return { at: Math.round(Date.now() / 1000), pools: out };
}

export default async (request) => {
  const headers = { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", "cache-control": "no-store" }, id = new URL(request.url).searchParams.get("chain");
  if (request.method !== "GET") return new Response('{"error":"method"}', { status: 405, headers });
  if (!Object.hasOwn(SLUG, id)) return new Response('{"error":"input"}', { status: 400, headers });
  // One answer per network serves every visitor for ten minutes.
  const keep = (s) => ({ ...headers, "netlify-cdn-cache-control": "public, durable, " + s, "netlify-vary": "query=chain" });
  try { return new Response(JSON.stringify(await read(id)), { headers: keep("max-age=600, stale-while-revalidate=1200") }); }
  catch (e) { console.error("pools", id, String(e?.message).slice(0, 60)); return new Response('{"error":"upstream"}', { status: 502, headers: keep("max-age=20") }); }
};
export const config = { path: "/api/pools" };
