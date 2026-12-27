// The numbers on the #stats page: swaps made through Cropwell, money in Cropwell's own vaults, and CWELL burned.
// Every part is read from its source. A part that cannot be read is null, and the page says so instead of showing a number.
import live from "../../site/js/mainnet-config.js";
import token from "../../src/token.json" with { type: "json" };

const DEAD = "0x000000000000000000000000000000000000dEaD", SINCE = 1798243200;   // 26 December 2026, the day mainnet swaps opened
const PAGES = 10, SHOWN = 20;
const same = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();
const number = (s) => /^\d+(\.\d+)?$/.test(s ?? "") ? String(s) : null;

async function rpc(chainId, calls, signal) {
  const r = await fetch(live.chains[chainId].rpc, { method: "POST", headers: { "content-type": "application/json" }, signal, body: JSON.stringify(calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }))) });
  const x = await r.json(); if (!Array.isArray(x)) throw new Error("rpc " + r.status);
  return calls.map((_, id) => { const a = x.find((y) => y.id === id); if (!a || a.error) throw new Error("rpc " + (a?.error?.code ?? "gap")); return a.result; });
}
async function readUint(chainId, to, data, signal) {
  const [x] = await rpc(chainId, [["eth_call", [{ to, data }, "latest"]]], signal);
  if (!/^0x[0-9a-fA-F]{64}$/.test(x)) throw new Error("no number");
  return BigInt(x);
}

// The listed token, or only its address: a token can give itself any name.
function side(chain, address, amount) {
  const [symbol] = Object.entries(chain.tokens).find(([, t]) => same(t.address, address)) || [];
  return { symbol: symbol || null, address: /^0x[0-9a-fA-F]{40}$/.test(address) ? address : null, amount: number(amount) };
}
// 0x keeps a record of every completed swap made with this site's key. The network itself then confirms each one shown.
async function swaps(signal) {
  const key = process.env.ZEROX_API_KEY; if (!key) throw new Error("no key");
  const seen = new Map(); let cursor, page = 0;
  do {
    const r = await fetch("https://api.0x.org/trade-analytics/swap?" + new URLSearchParams({ startTimestamp: SINCE, ...(cursor && { cursor }) }), { headers: { "0x-api-key": key, "0x-version": "v2" }, signal });
    if (!r.ok) throw new Error("0x " + r.status);
    const x = await r.json(); if (!Array.isArray(x.trades)) throw new Error("0x shape");
    for (const t of x.trades) {
      const paid = [t.fees?.integratorFee, ...(t.fees?.integratorFees || [])].some((f) => same(f?.recipient, live.fee.recipient));
      if (paid && Object.hasOwn(live.chains, t.chainId) && /^0x[0-9a-fA-F]{64}$/.test(t.transactionHash)) seen.set([t.chainId, t.transactionHash, t.tradeId].join(), t);
    }
    cursor = x.nextCursor;
  } while (cursor && ++page < PAGES);

  const all = [...seen.values()].sort((a, b) => b.timestamp - a.timestamp);
  const list = all.slice(0, SHOWN).map((t) => { const c = live.chains[t.chainId]; return { chain: t.chainId, hash: t.transactionHash, at: t.timestamp, sell: side(c, t.sellToken, t.sellAmount), buy: side(c, t.buyToken, t.buyAmount), status: "unknown" }; });
  await Promise.all(Object.keys(live.chains).map(async (id) => {
    const mine = list.filter((t) => t.chain === Number(id)); if (!mine.length) return;
    try { (await rpc(id, mine.map((t) => ["eth_getTransactionReceipt", [t.hash]]), signal)).forEach((x, i) => { if (x) mine[i].status = x.status === "0x1" ? "confirmed" : "failed"; }); }
    catch (e) { console.error("receipts", id, String(e?.message).slice(0, 60)); }
  }));
  // Anyone can create a token and give it a made-up price, so only trades with a listed token count towards the volume.
  const priced = all.filter((t) => { const c = live.chains[t.chainId]; return side(c, t.sellToken).symbol || side(c, t.buyToken).symbol; });
  return { count: all.length, more: !!cursor, volumeUsd: Math.round(priced.reduce((n, t) => n + Number(number(t.volumeUsd) || 0), 0) * 100) / 100, list };
}

// Only vaults marked as Cropwell's own. Morpho vaults run by others hold money from people who never used this site.
const tvl = (signal) => Promise.all(Object.entries(live.chains).filter(([, c]) => c.vault?.own).map(async ([id, c]) => ({
  chain: Number(id), asset: c.vault.asset, address: c.vault.address, amount: Number(await readUint(id, c.vault.address, "0x01e1d114", signal)) / 10 ** c.tokens[c.vault.asset].dec,   // totalAssets()
})));

async function burn(signal) {
  if (!token.address) return { launched: false, amount: 0 };
  const held = await readUint(token.chainId, token.address, "0x70a08231" + DEAD.slice(2).toLowerCase().padStart(64, "0"), signal);   // balanceOf(DEAD)
  return { launched: true, amount: Number(held / 10n ** 12n) / 1e6, link: `${token.explorer}/address/${DEAD}` };
}

export default async (request) => {
  const headers = { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", "cache-control": "no-store" };
  if (request.method !== "GET") return new Response('{"error":"method"}', { status: 405, headers });
  const signal = AbortSignal.timeout(8000), parts = { swaps, tvl, burn }, names = Object.keys(parts), out = { at: Math.floor(Date.now() / 1000) };
  const got = await Promise.allSettled(names.map((n) => parts[n](signal)));
  got.forEach((g, i) => { out[names[i]] = g.status === "fulfilled" ? g.value : null; if (g.reason) console.error("stats", names[i], String(g.reason?.message).slice(0, 60)); });
  // One answer serves every visitor for two minutes, whatever is added to the address, so visitors cannot use up the 0x allowance.
  const keep = got.every((g) => g.status === "fulfilled") ? "max-age=120, stale-while-revalidate=600" : "max-age=20";
  return new Response(JSON.stringify(out), { headers: { ...headers, "netlify-cdn-cache-control": "public, durable, " + keep, "netlify-vary": "query=none" } });
};
export const config = { path: "/api/stats" };
