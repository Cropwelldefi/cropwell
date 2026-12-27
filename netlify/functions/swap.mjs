// Asks 0x for a price or a quote and keeps the API key on the server.
// The fees and their recipient are fixed here, so a visitor cannot change them. A token is a listed symbol, or the address of one unlisted token.
import live from "../../site/js/mainnet-config.js";
import { bridge } from "../bridge.mjs";
import { feeFor } from "../holder-fee.mjs";
import token from "../token.mjs";
import { one, chains } from "../token-data.mjs";
import rules from "../../site/js/mainnet-token.js";

const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const bps = (n) => Number.isInteger(Number(n ?? NaN)) ? Number(n) : null;
const fees = (f) => f && { amount: f.amount, token: f.token };

// Whether the futures page may open positions where the visitor is. An unknown place counts as no.
export const region = (geo) => { const c = geo?.country?.code, part = c + "-" + geo?.subdivision?.code; return { futures: !!c && !live.perps.blocked.includes(c) && !live.perps.blocked.includes(part), known: !!c }; };

export default async (request, context) => {
  if (request.method !== "GET") return reply(405, { error: "method" });
  const key = process.env.ZEROX_API_KEY, q = new URL(request.url).searchParams, kind = q.get("kind");
  if (kind === "token") return token(q);
  if (kind === "region") return reply(200, region(context?.geo));
  // One token for the #tokens page. It is here because the free Netlify plan allows few rate limits.
  if (kind === "check") {
    const id = q.get("chain"), address = (q.get("address") || "").toLowerCase(); if (!chains.includes(id) || !rules.isAddress(address)) return reply(400, { error: "input" });
    try { return reply(200, await one(id, address)); } catch (e) { console.error("check", id, String(e?.message).slice(0, 60)); return reply(502, { error: "upstream" }); }
  }
  if (kind === "status") return reply(200, { ready: !!key });
  if (!key) return reply(503, { error: "not_ready" });

  if (kind?.startsWith("bridge-")) return bridge(q, key, reply);

  const chainId = q.get("chain"), chain = Object.hasOwn(live.chains, chainId) ? live.chains[chainId] : null, asset = (s) => !chain ? null : Object.hasOwn(chain.tokens, s) ? chain.tokens[s] : rules.isAddress(s) && !rules.listed(chain, s) ? { address: s } : null;
  const from = q.get("from"), to = q.get("to"), sell = asset(from), buy = asset(to), amount = q.get("amount") || "", slip = Number(q.get("slip")), taker = q.get("taker");
  if (!["price", "quote"].includes(kind) || !sell || !buy || !rules.pairOk(live, from, to) || !/^[1-9]\d{0,39}$/.test(amount) || !live.slippageBps.includes(slip)) return reply(400, { error: "input" });
  if (taker ? !/^0x[0-9a-fA-F]{40}$/.test(taker) : kind === "quote") return reply(400, { error: "input" });

  // A price only needs the wallet for its fee. 0x gets the address when a firm quote is made.
  const feeBps = await feeFor(taker);
  const ask = new URLSearchParams({ chainId, sellToken: sell.address, buyToken: buy.address, sellAmount: amount, slippagePpm: String(slip * 100),
    ...(Number.isInteger(feeBps) ? { swapFeeBps: String(feeBps) } : { swapFeePpm: String(feeBps * 100) }), swapFeeRecipient: live.fee.recipient, swapFeeToken: (rules.feeSide(from) === "to" ? buy : sell).address, ...(kind === "quote" && { taker }) });
  let r, x;
  try {
    r = await fetch(`https://api.0x.org/swap/allowance-holder/${kind}?${ask}`, { headers: { "0x-api-key": key, "0x-version": "v2" }, signal: AbortSignal.timeout(8000) });
    x = await r.json();
  } catch { return reply(502, { error: "upstream" }); }
  if (r.status === 429) return reply(429, { error: "busy" });
  // Only the error's short name goes to the log; the reply never repeats what 0x sent.
  if (!r.ok) { console.error("0x", r.status, String(x?.name).slice(0, 60)); return reply(502, { error: r.status === 400 || r.status === 422 ? "refused" : "upstream" }); }
  if (!x.liquidityAvailable) return reply(200, { error: "no_liquidity" });

  const t = x.transaction, tax = x.tokenMetadata || {};
  return reply(200, { feeBps, sellToken: x.sellToken, buyToken: x.buyToken, sellAmount: x.sellAmount, buyAmount: x.buyAmount, minBuyAmount: x.minBuyAmount, totalNetworkFee: x.totalNetworkFee,
    fees: { integratorFee: fees(x.fees?.integratorFee), zeroExFee: fees(x.fees?.zeroExFee) }, sources: [...new Set((x.route?.fills || []).map((f) => f.source))].slice(0, 8),
    tax: { from: bps(tax.sellToken?.sellTaxBps), to: bps(tax.buyToken?.buyTaxBps) },
    ...(kind === "quote" && t && { transaction: { to: t.to, data: t.data, value: t.value } }) });
};

// The free plan has a monthly allowance, so one visitor cannot use it all up.
export const config = { path: "/api/swap", rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] } };
