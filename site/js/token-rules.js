// The rules behind the statuses on the #tokens page. They sort trading data; they are not advice and do not predict a price.
// Every token goes through the same rules, CWELL included. The page prints these same limits, so the text and the code cannot drift apart.
(function (root) {
  const LIMITS = {
    trades24: 100, trades6: 20, liquidity: 25_000,        // less than this is "not enough data"
    share24: 60, share6: 55,                              // percent of trades that must point the same way
    thinPool: 5_000, newHours: 24, newPool: 100_000,       // high risk: a very small pool, or a new and small one
    noSellBuys: 50, noSellShare: 5,                       // high risk: many buys while almost nobody sells
    realSales: 10, realShare: 20,                         // so many real sales contradict a scan that says nobody can sell
    crash: 80, tax: 10,                                   // high risk, in percent: price lost in a day, tax on a trade
  };
  // GoPlus' terms ask for written permission before commercial use of its data:
  // leave this off until GoPlus has given it (docs.gopluslabs.io/reference/api-license-agreement-new, section 6).
  const goplus = false;
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase(), known = (n) => typeof n === "number" && Number.isFinite(n);
  const sum = (t) => t && known(t.buys) && known(t.sells) ? t.buys + t.sells : null, share = (t) => sum(t) ? t.buys / sum(t) * 100 : null;

  // t: one token with its largest pool, as /api/tokens gives it. at: when the numbers were read, in seconds.
  // Answers { status, reasons, notes }. A reason or note is [name, number].
  function rate(t, at, bad = () => false) {
    const p = t.pool, s = t.scan, risks = [], notes = [], gaps = [];
    const day = sum(p?.h24), up = share(p?.h24), sold = !!day && p.h24.sells >= LIMITS.realSales && 100 - up >= LIMITS.realShare;
    if (t.lookalike) risks.push(["lookalike"]);
    // Scans are sometimes wrong, for example about tokens that only let approved wallets trade. When real sales contradict one,
    // the sources disagree, and the page then gives no status instead of choosing a side.
    const noSale = !!s?.flags.includes("honeypot"), taxed = (s?.sellTax || 0) / 100 > LIMITS.tax, canSell = !!s && !noSale && !taxed;
    if ((noSale || taxed) && sold) gaps.push(["disagree", p.h24.sells]);
    else { if (noSale) risks.push(["honeypot"]); if (taxed) risks.push(["sellTax", s.sellTax / 100]); }
    for (const f of s?.flags || []) if (f !== "honeypot") (bad(f) ? risks : notes).push([f]);
    if (s?.buyTax) (s.buyTax / 100 > LIMITS.tax ? risks : notes).push(["buyTax", s.buyTax / 100]);
    if (s?.sellTax && !taxed) notes.push(["sellTax", s.sellTax / 100]);
    if (!s) notes.push(["unscanned"]);
    if (!p) return { status: risks.length ? "risk" : "unknown", reasons: risks.length ? risks : [["no_pool"]], notes };

    const hours = known(p.created) ? (at - p.created) / 3600 : null, up6 = share(p.h6);
    if (known(p.liquidity) && p.liquidity < LIMITS.thinPool) risks.push(["thin", p.liquidity]);
    else if (known(p.liquidity) && hours != null && hours < LIMITS.newHours && p.liquidity < LIMITS.newPool) risks.push(["new_small", p.liquidity]);
    if (day && p.h24.buys >= LIMITS.noSellBuys && 100 - up < LIMITS.noSellShare) (canSell ? gaps : risks).push([canSell ? "lopsided" : "no_sells", 100 - up]);
    if (known(p.change24) && p.change24 <= -LIMITS.crash) risks.push(["crash", p.change24]);
    if (hours != null && hours < 24 * 7) notes.push(["young", hours]);
    if (risks.length) return { status: "risk", reasons: risks, notes };

    if (!known(p.liquidity)) gaps.push(["no_liquidity"]); else if (p.liquidity < LIMITS.liquidity) gaps.push(["small_pool", p.liquidity]);
    if (day == null || day < LIMITS.trades24) gaps.push(["few_trades", day]);
    if (sum(p.h6) == null || sum(p.h6) < LIMITS.trades6) gaps.push(["few_trades6", sum(p.h6)]);
    if (!known(p.change24)) gaps.push(["no_change"]);
    if (gaps.length) return { status: "unknown", reasons: gaps, notes };

    const reasons = [["share24", up], ["share6", up6], ["change", p.change24]];
    if (up >= LIMITS.share24 && up6 >= LIMITS.share6 && p.change24 > 0) return { status: "buying", reasons, notes };
    if (100 - up >= LIMITS.share24 && 100 - up6 >= LIMITS.share6 && p.change24 < 0) return { status: "selling", reasons, notes };
    return { status: "mixed", reasons, notes };
  }
  // A token that borrows the symbol of a listed one, or CWELL's, under another address.
  const lookalike = (chain, token, chainId, address, symbol) => /^c+w+e+l+$/i.test(symbol) ? !(token.address && token.chainId === Number(chainId) && same(token.address, address))
    : Object.entries(chain.tokens).some(([k, t]) => same(k, symbol) && !same(t.address, address));
  // Tokens the project owner earns from beyond the swap fee. Tokens launched here are found on the network, in netlify/token-data.mjs.
  const interest = (token, chainId, address) => !!token.address && token.chainId === Number(chainId) && same(token.address, address) ? "cwell" : null;
  const api = { LIMITS, goplus, rate, lookalike, interest, sum, share };
  if (typeof module === "object") module.exports = api; else root.CWRules = api;
})(globalThis);
