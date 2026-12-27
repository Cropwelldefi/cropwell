// Lets people connect their own AI to Cropwell (Model Context Protocol). The tools only read prices and vault figures
// and make a link to the swap page. Nothing here can hold a key, sign, or send a transaction.
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import live from "../../site/js/mainnet-config.js";
import rates from "../../site/js/mainnet-rates.js";
import link from "../../site/js/mainnet-link.js";
import swap from "./swap.mjs";
import token from "../../src/token.json" with { type: "json" };

const ids = Object.fromEntries(Object.entries(live.chains).map(([id, c]) => [c.name, id])), names = Object.keys(ids);
const symbols = [...new Set(Object.values(live.chains).flatMap((c) => Object.keys(c.tokens)))];
const SLIP = 50, KEEP_MS = 10_000, PER_MINUTE = 90;   // Slippage limit in hundredths of a percent, as preset on the swap page.

const units = (text, dec) => { const [a, b = ""] = text.split("."); return BigInt(a + b.padEnd(dec, "0")).toString(); };
const decimal = (x, dec) => { const s = String(x).padStart(dec + 1, "0"), rest = dec ? s.slice(-dec).replace(/0+$/, "") : ""; return s.slice(0, s.length - dec) + (rest && "." + rest); };
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const no = (text) => ({ isError: true, content: [{ type: "text", text }] });

const WHY = {
  not_ready: "Mainnet swaps are closed at the moment.", busy: "Too many requests. Wait a minute and try again.", no_liquidity: "No route was found for this trade. Another amount or token may work.",
  refused: "0x could not price this trade. A larger amount may work.", upstream: "The price service did not answer. Try again shortly.",
};
// Many people's requests can arrive from one AI provider's address, so quotes are briefly reused and capped here as well.
const kept = new Map(); let recent = [];
async function price(params) {
  const key = new URLSearchParams(params).toString(), now = Date.now(), old = kept.get(key);
  if (old && now - old.at < KEEP_MS) return old.answer;
  recent = recent.filter((t) => now - t < 60_000);
  if (recent.length >= PER_MINUTE) return { error: "busy" };
  recent.push(now);
  for (const [k, v] of kept) if (now - v.at >= KEEP_MS) kept.delete(k);
  // The site's own price function, so the fee, its recipient and the token list are the same as on the swap page.
  const answer = swap(new Request("https://cropwell.invalid/api/swap?" + key)).then((r) => r.json()).catch(() => ({ error: "upstream" }));
  kept.set(key, { at: now, answer });
  return answer;
}

const network = z.enum(names).describe("Network to use");
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

function build(origin) {
  const server = new McpServer({ name: "cropwell", title: "Cropwell", version: "1.0.0" }, {
    instructions: "Cropwell shows real swap prices (through 0x) and Morpho vault figures on Base and Robinhood Chain. These tools cannot trade. To trade, the user opens the review link, checks the numbers and signs in their own wallet. No tool needs a wallet address, private key or seed phrase, so never ask for a key or seed phrase. Swaps use real money and cannot be undone.",
  });
  server.registerTool("list_tokens", {
    title: "List networks and tokens", annotations: { ...readOnly, openWorldHint: false },
    description: "Lists the networks and tokens that can be swapped on Cropwell, with contract addresses and fees.",
  }, async () => ok({
    networks: Object.entries(live.chains).map(([id, c]) => ({ network: c.name, chainId: Number(id), tokens: Object.entries(c.tokens).map(([symbol, t]) => ({ symbol, name: t.name, address: symbol === "ETH" ? "native" : t.address })) })),
    fees: { cropwell: `${live.fee.bps / 100}% of the amount paid, to the project owner${token.address ? ". Wallets holding CWELL can pay less; the review page shows their rate" : ""}`, zeroEx: "0x adds its own fee on some pairs", other: "Pool fees are part of the price. The network cost is extra." },
    notes: ["ETH and WETH cannot be swapped for each other here.", "The CWELL token is not listed."],
  }));

  server.registerTool("get_swap_quote", {
    title: "Get a swap quote and review link", annotations: readOnly,
    description: "Gets a real, current price for a swap and a link that opens Cropwell's swap page with this trade filled in. It does not trade: the user must open the link, review the final numbers and sign in their own wallet.",
    inputSchema: z.object({
      network, pay: z.enum(symbols).describe("Token the user pays"), receive: z.enum(symbols).describe("Token the user receives"),
      amount: z.string().max(34).describe('Amount to pay, in whole units of the token, such as "0.002"'),
    }),
  }, async ({ network: name, pay, receive, amount }) => {
    const chain = ids[name], c = live.chains[chain], trade = link.read([chain, pay, receive, amount].join("/"), live);
    if (!trade) return no(`This trade is not possible. Tokens on ${name}: ${Object.keys(c.tokens).join(", ")}. The two tokens must differ, ETH and WETH cannot be swapped for each other, and the amount must be a plain number above zero.`);
    const p = await price({ kind: "price", chain, from: pay, to: receive, amount: units(amount, c.tokens[pay].dec), slip: SLIP });
    if (p.error) return no(WHY[p.error] || WHY.upstream);
    const show = (x, s) => `${decimal(x, c.tokens[s].dec)} ${s}`, z0 = p.fees.zeroExFee, paidIn = z0 && [pay, receive].find((s) => same(c.tokens[s].address, z0.token));
    return ok({
      network: name, pays: `${amount} ${pay}`, receivesAbout: show(p.buyAmount, receive), minimumReceived: show(p.minBuyAmount, receive), slippageLimit: `${SLIP / 100}%`,
      cropwellFee: p.fees.integratorFee ? show(p.fees.integratorFee.amount, pay) : "not stated", zeroExFee: !z0 || z0.amount === "0" ? "none on this trade" : paidIn ? show(z0.amount, paidIn) : "charged in another token",
      networkCostEstimate: /^\d+$/.test(p.totalNetworkFee) ? `${decimal(p.totalNetworkFee, 18)} ETH` : "shown in the wallet", quotedAt: new Date().toISOString(),
      reviewLink: origin + link.path(trade),
      notes: ["Both fees are already taken out of the amount received. The network cost is extra.", "The price moves. The review page gets a new quote and shows the price impact before the user signs.", ...([pay, receive].some((s) => c.tokens[s].bridged) ? ["USDT on Base is a bridged version that Tether does not issue or redeem."] : [])],
    });
  });

  server.registerTool("get_earn_info", {
    title: "Get Earn figures: vaults and staking", annotations: readOnly,
    description: "Shows the Morpho lending vaults on the chosen network: past 7-day rate as APY and APR, size, free money and what backs the loans. Also shows the staked ETH tokens on Base with their recent rate. It cannot deposit, withdraw or stake.",
    inputSchema: z.object({ network }),
  }, async ({ network: name }) => {
    const chain = ids[name], { tokens } = live.chains[chain], percent = (n) => Number.isFinite(n) ? `${(n * 100).toFixed(2)}%` : "not available";
    const backs = { major: "Bitcoin and ETH, or tokens that stand for them", mixed: "a wider mix, with smaller coins or synthetic dollars", rwa: "tokenized real-world assets, such as private credit or stocks" };
    const vaults = await Promise.all(live.vaults.filter((v) => v.chain === chain).map(async (v) => {
      const get = async (path) => { const r = await fetch(`https://api.morpho.org/v1/vaults-v2/${chain}:${v.address}/${path}`, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error("HTTP " + r.status); return (await r.json()).data; };
      const [state, rate] = (await Promise.allSettled([get("state"), get("apy-averages?lookback=seven_days")])).map((x) => x.value), y = rate?.apy;
      const money = (x) => /^\d+$/.test(x) ? `${decimal(x, tokens[v.asset].dec)} ${v.asset}` : "not available";
      return { vault: v.name, runBy: v.by, address: v.address, token: v.asset, past7DaysApy: percent(y), past7DaysApr: percent(Math.log(1 + y)), inVault: money(state?.total_assets), freeToWithdraw: money(state?.withdrawable_assets), loansBackedBy: v.kinds.map((k) => backs[k]).join("; "), ...(v.small && { size: "small vault" }), page: `${origin}/#earn/${v.id}` };
    }));
    const staking = await Promise.all(live.stakes.filter((s) => s.chain === chain).map(async (s) => {
      const y = await fetch(rates.STAKING[s.id].url, { signal: AbortSignal.timeout(8000) }).then((r) => r.ok ? r.json() : null).then(rates.STAKING[s.id].read).catch(() => null);
      return { name: s.name, runBy: s.by, token: s.asset, address: tokens[s.asset].address, recentApr: percent(y == null ? NaN : rates.aprOf(y)), recentApy: percent(y ?? NaN), fee: `Staking and unstaking are swaps: ${live.fee.bps / 100}% each to the project owner, and usually 0.15% each to 0x`, page: `${origin}/#earn/${s.id}` };
    }));
    return ok({
      network: name, vaults, ...(staking.length && { staking }), cropwellFeeOnVaults: "none", page: `${origin}/earn/`,
      notes: ["Rates are from the past, after the vaults' own fees, and are not a promise or forecast. APY counts interest on interest, APR does not.", "A higher rate usually means more risk. Deposits can lose value, are not insured, and withdrawals can have to wait.", "The vaults are run by outside firms, not Cropwell. Their fees and further risks are shown on each vault's page."],
    });
  });
  return server;
}

const refuse = (status, message) => new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32600, message } }), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...(status === 405 && { allow: "POST" }) } });

export default async (request) => {
  if (request.method !== "POST") return refuse(405, "Use POST");
  const url = new URL(request.url), from = request.headers.get("origin");
  // AI apps call from their servers and send no Origin. Another website's page has no business here.
  if (from && from !== url.origin) return refuse(403, "Origin not allowed");
  const text = await request.text(); let body;
  if (text.length > 20_000) return refuse(413, "Too large");
  try { body = JSON.parse(text); } catch { return refuse(400, "Not JSON"); }
  // One request at a time: a batch would get around the rate limit.
  if (!body || typeof body !== "object" || Array.isArray(body)) return refuse(400, "Send one message per request");
  const handler = createMcpHandler(() => build(url.origin), { maxSubscriptions: 0, onerror: (e) => console.error("mcp", String(e?.message).slice(0, 120)) });
  return handler.fetch(new Request(request.url, { method: "POST", headers: request.headers, body: text }));
};

export const config = { path: "/mcp", rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] } };
