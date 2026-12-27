// Asks 0x's cross-chain service for a bridge quote or for the progress of a transfer.
// The fee, its recipient, the provider and the pairs are fixed here. The money goes to the address that sends it, or, on Solana, to the address the user entered.
// Called by functions/swap.mjs, so that both share one rate limit: Netlify's free plan allows two rules, and both are in use.
import live from "../site/js/mainnet-config.js";
import route from "../site/js/mainnet-route.js";

// For a price before a wallet is connected or an address is entered. Such a quote is never sent back with a transaction.
const NOBODY = "0x1111111111111111111111111111111111111111", NOBODY_SOLANA = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SOLANA_RPC = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"], HASH = /^0x[0-9a-f]{64}$/i, SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
const amountOf = (f) => f && { amount: f.amount, token: f.token };
const STATE = { bridge_filled: "done", origin_tx_reverted: "failed" }, FAILURE = { refund_succeeded: "refunded", refund_pending: "refunding", no_actions_required: "failed", failed: "stuck" };

// Asks public nodes in turn, until one answers.
async function node(urls, method, params) {
  for (const url of urls) try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(3000), body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }), x = await r.json();
    if (x.result !== undefined && !x.error) return x.result;
  } catch { /* the next one */ }
  throw new Error("no node answered");
}
// Chainlink's dollar price, independent of 0x. An old one is not used.
const seen = {};
async function usd(kind) {
  if (kind === "USD") return 1;
  if (seen[kind]?.at > Date.now() - 60000) return seen[kind].price;
  const x = await node(live.bridge.feeds.rpc, "eth_call", [{ to: live.bridge.feeds[kind], data: "0xfeaf968c" }, "latest"]), word = (i) => BigInt("0x" + x.slice(2 + 64 * i, 66 + 64 * i)), price = Number(word(1)) / 1e8;
  if (!(price > 0 && price < 1e7) || Date.now() / 1000 - Number(word(3)) > 26 * 3600) throw new Error("no fresh price");
  seen[kind] = { price, at: Date.now() }; return price;
}
// What is at a Solana address: an ordinary wallet, nothing yet, or something that must not be sent to, such as a token.
async function account(address) {
  const { value } = await node(SOLANA_RPC, "getAccountInfo", [address, { encoding: "base64", commitment: "confirmed" }]);
  return !value ? "new" : value.owner === "11111111111111111111111111111111" && !value.executable && !value.data?.[0] ? "wallet" : "other";
}

export async function bridge(q, key, reply) {
  const kind = q.get("kind"), chain = q.get("chain") || "", ask = async (path, params) => {
    const r = await fetch(`https://api.0x.org/cross-chain/${path}?${new URLSearchParams(params)}`, { headers: { "0x-api-key": key, "0x-version": "v2" }, signal: AbortSignal.timeout(9000) });
    return [r.status, await r.json()];
  };
  const refuse = (status, x) => { console.error("0x bridge", status, String(x?.name).slice(0, 60)); return status === 429 ? reply(429, { error: "busy" }) : reply(502, { error: status === 400 || status === 422 ? "refused" : "upstream" }); };

  if (kind === "bridge-account") {
    const address = q.get("address") || ""; if (!route.isSolana(address)) return reply(400, { error: "input" });
    try { return reply(200, { account: await account(address) }); } catch { return reply(502, { error: "upstream" }); }
  }
  if (kind === "bridge-status") {
    const hash = q.get("hash") || "", id = q.get("id") || "";
    if (!Object.hasOwn(live.bridge.nets, chain) || !HASH.test(hash) || !/^0x[0-9a-f]{16,64}$/i.test(id)) return reply(400, { error: "input" });
    let s, x; try { [s, x] = await ask("status", { originChain: chain, originTxHash: hash, quoteId: id }); } catch { return reply(502, { error: "upstream" }); }
    if (s === 404) return reply(200, { state: "waiting" });
    if (s !== 200) return refuse(s, x);
    const there = (x.transactions || []).filter((t) => String(t.chainId) !== chain && (HASH.test(t.txHash || "") || SIGNATURE.test(t.txHash || ""))).pop();
    return reply(200, { state: x.failure ? FAILURE[x.failure.status] || "waiting" : STATE[x.status] || "waiting", hash: there?.txHash });
  }

  const from = q.get("from") || "", dest = q.get("dest") || "", to = q.get("to") || "", amount = q.get("amount") || "", taker = q.get("taker"), recipient = q.get("recipient"), firm = kind === "bridge-quote";
  const p = route.plan(live, { chain, from, dest, to });
  if (!["bridge-price", "bridge-quote"].includes(kind) || !p || !/^[1-9]\d{0,29}$/.test(amount) || (taker ? !/^0x[0-9a-fA-F]{40}$/.test(taker) : firm)) return reply(400, { error: "input" });
  // Only Solana takes an address from the user. Everywhere else the money goes to the address that sends it.
  if (p.there.solana ? (recipient ? !route.isSolana(recipient) : firm) : recipient) return reply(400, { error: "input" });
  let s, x, worth;
  try {
    [[s, x], worth] = await Promise.all([ask("quotes", { originChain: chain, destinationChain: dest, sellToken: p.sell.address, buyToken: p.buy.address, sellAmount: amount, originAddress: taker || NOBODY, ...(p.there.solana && { destinationAddress: recipient || NOBODY_SOLANA }),
      sortQuotesBy: "price", maxNumQuotes: 1, includedBridges: live.bridge.provider, slippageBps: live.bridge.slippageBps, feeBps: live.bridge.fee.bps, feeRecipient: live.fee.recipient }),
    // Assets of one kind need no prices, unless the page finds a swap on the way. It refuses that swap when they are missing.
    Promise.all([usd(p.sell.kind), usd(p.buy.kind)]).catch((e) => { if (p.sell.kind === p.buy.kind) return null; throw e; })]);
  } catch (e) { console.error("bridge", String(e?.message).slice(0, 60)); return reply(502, { error: "upstream" }); }
  if (s !== 200) return refuse(s, x);
  const b = x.quotes?.[0]; if (!x.liquidityAvailable || !b) return reply(200, { error: "no_liquidity" });
  const t = b.transaction?.details;
  return reply(200, { originChainId: x.originChainId, destinationChainId: x.destinationChainId, sellToken: x.sellToken, buyToken: x.buyToken, sellAmount: b.sellAmount, buyAmount: b.buyAmount, minBuyAmount: b.minBuyAmount,
    fees: { integratorFee: amountOf(b.fees?.integratorFee), zeroExFee: amountOf(b.fees?.zeroExFee) }, totalNetworkFee: b.gasCosts?.totalNetworkFee, seconds: b.estimatedTimeSeconds, ...(worth && { usd: { from: worth[0], to: worth[1] } }),
    ...(firm && t && { quoteId: b.quoteId, transaction: { to: t.to, data: t.data, value: t.value } }) });
}
