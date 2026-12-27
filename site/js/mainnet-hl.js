// What an order to Hyperliquid looks like and how it is signed. No screen and no network here, so every rule can be tested.
// Follows Hyperliquid's own Python SDK (hyperliquid/utils/signing.py); test/futures.test.js compares the two.
(function (root) {
  const ZERO = "0x0000000000000000000000000000000000000000";

  /* ---------- signing ---------- */
  // MessagePack for the few kinds of value an action holds. The order of the fields is part of what is signed.
  function pack(x, out = []) {
    const big = (n, bytes) => { for (let i = bytes - 1; i >= 0; i--) out.push(Number((BigInt(n) >> BigInt(8 * i)) & 255n)); };
    const head = (n, small, limit, long) => { if (n < limit) out.push(small + n); else if (long[0] && n < 256) out.push(long[0], n); else if (n < 65536) { out.push(long[1]); big(n, 2); } else throw new Error("Too long to sign"); };
    if (typeof x === "boolean") out.push(x ? 0xc3 : 0xc2);
    else if (typeof x === "number") {
      if (!Number.isSafeInteger(x) || x < 0) throw new Error("Only whole numbers can be signed");
      if (x < 128) out.push(x); else if (x < 256) out.push(0xcc, x); else if (x < 65536) { out.push(0xcd); big(x, 2); } else if (x < 2 ** 32) { out.push(0xce); big(x, 4); } else { out.push(0xcf); big(x, 8); }
    } else if (typeof x === "string") { const b = new TextEncoder().encode(x); head(b.length, 0xa0, 32, [0xd9, 0xda]); out.push(...b); }
    else if (Array.isArray(x)) { head(x.length, 0x90, 16, [0, 0xdc]); x.forEach((y) => pack(y, out)); }
    else if (x && typeof x === "object") { const e = Object.entries(x); head(e.length, 0x80, 16, [0, 0xde]); for (const [k, v] of e) { pack(k, out); pack(v, out); } }
    else throw new Error("Cannot sign this value");
    return out;
  }
  function hash(ethers, action, nonce, expiresAfter) {
    const eight = (n) => ethers.getBytes(ethers.toBeHex(n, 8));
    return ethers.keccak256(ethers.concat([new Uint8Array(pack(action)), eight(nonce), "0x00", ...(expiresAfter ? ["0x00", eight(expiresAfter)] : [])]));
  }
  // Orders, cancels and leverage: the wallet signs a hash of the action.
  const orderData = (ethers, net, action, nonce, expiresAfter) => [{ name: "Exchange", version: "1", chainId: 1337, verifyingContract: ZERO },
    { Agent: [{ name: "source", type: "string" }, { name: "connectionId", type: "bytes32" }] }, { source: net === "Mainnet" ? "a" : "b", connectionId: hash(ethers, action, nonce, expiresAfter) }];
  // What only the user's own wallet can sign: the project's fee, a key that can place orders until a given time, and a withdrawal to that same wallet.
  const plain = (net, chainId, nonce) => ({ hyperliquidChain: net, signatureChainId: "0x" + Number(chainId).toString(16), nonce });
  const feeAction = (net, chainId, builder, tenthBps, nonce) => ({ type: "approveBuilderFee", ...plain(net, chainId, nonce), maxFeeRate: tenthBps / 1000 + "%", builder: builder.toLowerCase() });
  const keyAction = (net, chainId, address, name, until, nonce) => ({ type: "approveAgent", ...plain(net, chainId, nonce), agentAddress: address.toLowerCase(), agentName: `${name} valid_until ${until}` });
  const withdrawAction = (net, chainId, wallet, amount, time) => { const { nonce, ...p } = plain(net, chainId, time); return { type: "withdraw3", ...p, destination: wallet.toLowerCase(), amount, time: nonce }; };
  const FIELDS = { approveBuilderFee: ["ApproveBuilderFee", [["maxFeeRate", "string"], ["builder", "address"]]], approveAgent: ["ApproveAgent", [["agentAddress", "address"], ["agentName", "string"]]], withdraw3: ["Withdraw", [["destination", "string"], ["amount", "string"]]] };
  function plainData(a) {
    const [name, own] = FIELDS[a.type], fields = [["hyperliquidChain", "string"], ...own, [a.type === "withdraw3" ? "time" : "nonce", "uint64"]];
    return [{ name: "HyperliquidSignTransaction", version: "1", chainId: Number(a.signatureChainId), verifyingContract: ZERO }, { ["HyperliquidTransaction:" + name]: fields.map(([name, type]) => ({ name, type })) }, Object.fromEntries(fields.map(([k]) => [k, a[k]]))];
  }
  const split = (ethers, signature) => { const { r, s, v } = ethers.Signature.from(signature); return { r, s, v }; };

  /* ---------- numbers ---------- */
  const trim = (t) => t.includes(".") ? t.replace(/\.?0+$/, "") : t;
  // Prices have at most 5 significant digits and 6 minus the coin's size decimals after the point. Whole numbers are always allowed.
  function price(n, szDecimals) {
    if (!(n > 0) || !Number.isFinite(n)) return null;
    const t = n >= 1e5 ? String(Math.round(n)) : trim(Number(n.toPrecision(5)).toFixed(6 - szDecimals));
    return Number(t) > 0 ? t : null;
  }
  // Sizes are cut off, never rounded up, so an order is not larger than asked. The tiny factor undoes binary rounding such as 0.29 * 100.
  function size(n, szDecimals) {
    if (!(n > 0) || !Number.isFinite(n)) return null;
    const f = 10 ** szDecimals, t = trim((Math.floor(n * f * (1 + 1e-12)) / f).toFixed(szDecimals));
    return Number(t) > 0 ? t : null;
  }

  /* ---------- actions ---------- */
  const order = ({ asset, buy, px, sz, reduce = false, tif = "Gtc", cloid }) => ({ a: asset, b: buy, p: px, s: sz, r: reduce, t: { limit: { tif } }, ...(cloid && { c: cloid }) });
  // A stop loss or take profit: once the mark price reaches "at", close at the market, at most 10% further away.
  const trigger = ({ asset, buy, at, sz, kind, szDecimals }) => ({ a: asset, b: buy, p: price(at * (buy ? 1.1 : 0.9), szDecimals), s: sz, r: true, t: { trigger: { isMarket: true, triggerPx: price(at, szDecimals), tpsl: kind } } });
  const place = (orders, fee) => ({ type: "order", orders, grouping: orders.length > 1 ? "normalTpsl" : "na", ...(fee?.f > 0 && { builder: { b: fee.b.toLowerCase(), f: fee.f } }) });
  const cancel = (asset, oid) => ({ type: "cancel", cancels: [{ a: asset, o: oid }] });
  const leverage = (asset, times) => ({ type: "updateLeverage", asset, isCross: false, leverage: times });

  /* ---------- estimates ---------- */
  // Walks through the order book: the average price for this size, or null when the visible book is too thin.
  function fill(levels, sz) {
    let left = sz, paid = 0;
    for (const l of levels || []) { const take = Math.min(left, Number(l.sz)); paid += take * Number(l.px); left -= take; if (left <= sz * 1e-9) return paid / sz; }
    return null;
  }
  // The highest leverage allowed at this position value, from Hyperliquid's margin tiers.
  function tierMax(coin, tables, value) {
    const tiers = (tables || []).find(([id]) => id === coin.marginTableId)?.[1]?.marginTiers || [];
    return tiers.reduce((max, t) => value >= Number(t.lowerBound) ? t.maxLeverage : max, coin.maxLeverage);
  }
  // Where an isolated position is closed by force. Source: hyperliquid-docs/trading/liquidations. Maintenance is half the initial margin at the highest leverage.
  function liquidation({ buy, px, times, max }) {
    const l = 1 / (2 * max), side = buy ? 1 : -1, at = px - side * px * (1 / times - l) / (1 - l * side);
    return at > 0 ? at : 0;
  }
  // What can leave Hyperliquid now, in USDC. Accounts with one balance for everything keep it in the spot state.
  function withdrawable(mode, perps, spot) {
    if (!["unifiedAccount", "portfolioMargin"].includes(mode)) return Math.max(0, Number(perps?.withdrawable) || 0);
    const u = spot?.balances?.find((b) => b.coin === "USDC"); return u ? Math.max(0, Number(u.total) - Number(u.hold)) : 0;
  }
  // The first reason not to send this order, as a short name, or null.
  function problem({ buy, px, usd, times, max, free, tp, sl, liq, reduce }) {
    if (!(px > 0)) return "price";
    if (!(usd >= 10)) return "small";
    if (!reduce && !(Number.isInteger(times) && times >= 1 && times <= max)) return "leverage";
    if (!reduce && free != null && usd / times > free) return "funds";
    const past = (a, b) => buy ? a > b : a < b;
    if (tp != null && !past(tp, px)) return "tp";
    if (sl != null && !past(px, sl)) return "sl";
    if (sl != null && liq && !past(sl, liq)) return "sl_late";
    return null;
  }
  // Hyperliquid answers "ok" even when an order inside was refused. Returns [{ filled | resting | waiting | error }].
  function outcome(answer) {
    if (answer?.status !== "ok") return [{ error: String(answer?.response || "No answer") }];
    const list = answer.response?.data?.statuses;
    return list ? list.map((s) => typeof s === "string" ? { waiting: s } : s) : [{ done: true }];
  }

  const api = { pack, hash, orderData, feeAction, keyAction, withdrawAction, plainData, split, price, size, order, trigger, place, cancel, leverage, fill, tierMax, liquidation, withdrawable, problem, outcome };
  if (typeof module === "object") module.exports = api; else root.CWHl = api;
})(globalThis);
