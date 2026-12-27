/* global CWMainnet, CWToken, CWRules */
// The #tokens page: tokens on Base and Robinhood Chain with a status made from trading data and a contract scan.
// #tokens/<chain>/<address> opens one token. Numbers come from /api/tokens and /api/swap?kind=check, the rules from token-rules.js.
{
  const CW = window.CW, { L, store } = CW, $ = (s) => document.querySelector(s), page = $("#tokens"), chains = CWMainnet.chains, R = CWRules, M = R.LIMITS;
  const S = { chain: chains[store.get("cw-tokens-net")] ? store.get("cw-tokens-net") : "8453", status: "", sort: "volume", find: "", got: {}, state: {}, one: null, open: new Set() };
  const loc = () => CW.lang === "zh" ? "zh-CN" : "en-US", esc = (s) => String(s).replace(/[&<>"']/g, (m) => "&#" + m.charCodeAt(0) + ";"), short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
  const num = (n, o) => Number(n).toLocaleString(loc(), o), pct = (n) => num(n, { maximumFractionDigits: Math.abs(n) < 10 ? 1 : 0 }) + "%", change = (n) => n == null ? "–" : (n > 0 ? "+" : "") + pct(n);
  const usd = (n) => n == null ? "–" : "$" + num(n, n >= 1000 ? { notation: "compact", maximumFractionDigits: 1 } : n >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 });
  const date = (t) => new Date(t * 1000).toLocaleString(loc(), { dateStyle: "medium", timeStyle: "short" }), link = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noreferrer">${text}</a>`;
  const age = (h) => h < 48 ? L(`${num(Math.max(1, Math.round(h)))} hours`, `${num(Math.max(1, Math.round(h)))} 小时`) : L(`${num(Math.round(h / 24))} days`, `${num(Math.round(h / 24))} 天`);

  const STATUS = () => ({ buying: L("Strong buying", "买盘强劲"), selling: L("Strong selling", "卖盘强劲"), risk: L("High rug risk", "跑路风险高"), mixed: L("No clear pressure", "无明显倾向"), unknown: L("Not enough data", "数据不足") });
  // Each reason and note in plain words, with the number that caused it.
  const SAY = () => ({ ...CWToken.signs(L),
    lookalike: () => L("It uses the symbol of a well-known token or of CWELL, but its address is a different one.", "它使用了知名代币或 CWELL 的符号，但地址不同。"),
    buyTax: (n) => L(`The scan's test buy lost ${pct(n)} to a tax.`, `扫描的测试买入被收取 ${pct(n)} 的税。`), sellTax: (n) => L(`The scan's test sale lost ${pct(n)} to a tax.`, `扫描的测试卖出被收取 ${pct(n)} 的税。`),
    unscanned: () => L("No contract scan is available, so hidden traps in its code would not show here.", "没有可用的合约扫描，因此其代码中的隐藏陷阱不会在此显示。"),
    no_pool: () => L("DEX Screener returned no trading pool for this address on this network.", "DEX Screener 未返回该地址在此网络上的交易池。"),
    thin: (n) => L(`Its largest pool holds only ${usd(n)}. One sale or withdrawal can sink the price.`, `其最大资金池仅有 ${usd(n)}。一笔卖出或撤资就可能使价格崩跌。`),
    new_small: (n) => L(`Its largest pool is less than ${M.newHours} hours old and holds ${usd(n)}.`, `其最大资金池创建不足 ${M.newHours} 小时，仅有 ${usd(n)}。`),
    no_sells: (n) => L(`Only ${pct(n)} of the past day's trades were sales. That can mean holders are unable to sell.`, `过去一天的交易中只有 ${pct(n)} 是卖出，这可能意味着持有者无法卖出。`),
    lopsided: (n) => L(`Only ${pct(n)} of the past day's trades were sales, although the scan could sell. Counts this uneven often come from bots.`, `过去一天的交易中只有 ${pct(n)} 是卖出，但扫描能够成功卖出。如此悬殊的比例往往来自机器人。`),
    disagree: (n) => L(`The sources disagree. The contract scan failed to sell this token or lost much of it to a tax, yet DEX Screener counted ${num(n)} sales in 24 hours. Some wallets may be blocked from selling.`, `来源不一致。合约扫描未能卖出该代币，或卖出时被收取高额税款，但 DEX Screener 在 24 小时内统计到 ${num(n)} 笔卖出。部分钱包可能无法卖出。`),
    crash: (n) => L(`The price fell ${pct(-n)} in 24 hours.`, `价格在 24 小时内下跌了 ${pct(-n)}。`), young: (h) => L(`Its largest pool is only ${age(h)} old.`, `其最大资金池仅创建了 ${age(h)}。`),
    no_liquidity: () => L("The size of its pool is not known.", "其资金池规模未知。"), small_pool: (n) => L(`Its largest pool holds ${usd(n)}. This page needs ${usd(M.liquidity)} to judge pressure.`, `其最大资金池有 ${usd(n)}。本页需要达到 ${usd(M.liquidity)} 才能判断倾向。`),
    few_trades: (n) => L(`${n == null ? "No trade count" : num(n) + " trades"} in 24 hours. This page needs ${M.trades24}.`, `24 小时内${n == null ? "没有交易次数数据" : `有 ${num(n)} 笔交易`}，本页需要 ${M.trades24} 笔。`),
    few_trades6: (n) => L(`${n == null ? "No trade count" : num(n) + " trades"} in 6 hours. This page needs ${M.trades6}.`, `6 小时内${n == null ? "没有交易次数数据" : `有 ${num(n)} 笔交易`}，本页需要 ${M.trades6} 笔。`), no_change: () => L("The 24-hour price change is not known.", "24 小时价格变化未知。"),
    share24: (n) => L(`${pct(n)} of the trades in 24 hours were buys and ${pct(100 - n)} were sales.`, `24 小时内 ${pct(n)} 的交易为买入，${pct(100 - n)} 为卖出。`), share6: (n) => L(`In the last 6 hours, ${pct(n)} were buys.`, `最近 6 小时内，买入占 ${pct(n)}。`),
    change: (n) => L(`The price changed by ${change(n)} in 24 hours.`, `24 小时价格变化为 ${change(n)}。`),
  });
  const RULE = () => ({
    buying: L(`Rule: at least ${M.share24}% buys over 24 hours and ${M.share6}% over 6 hours, with a rising price.`, `规则：24 小时内买入至少占 ${M.share24}%，6 小时内至少占 ${M.share6}%，且价格上涨。`),
    selling: L(`Rule: at least ${M.share24}% sales over 24 hours and ${M.share6}% over 6 hours, with a falling price.`, `规则：24 小时内卖出至少占 ${M.share24}%，6 小时内至少占 ${M.share6}%，且价格下跌。`),
    risk: L("Rule: one warning sign from the list below is enough. It is a reason for caution, not proof of a scam.", "规则：出现下方列表中的任一风险迹象即可。这是需要谨慎的理由，并不证明它是骗局。"),
    mixed: L("Rule: there is enough data, but buys, sales and price do not all point the same way.", "规则：数据充足，但买入、卖出和价格的方向并不一致。"),
    unknown: L("Rule: with too little data, or sources that disagree, any status would be a guess.", "规则：数据过少或来源不一致时，任何状态都只是猜测。"),
  });
  const rated = (t, at) => R.rate(t, at, (f) => CWToken.level(f) === "bad");
  const say = ([k, n]) => { const x = SAY()[k]; return typeof x === "function" ? x(n) : x; }, items = (list) => `<ul>${list.map((r) => `<li>${esc(say(r))}</li>`).join("")}</ul>`;

  function detail(t, r, got) {
    const p = t.pool, c = chains[got.chain], total = p && R.sum(p.h24);
    return `<div class="why"><div><h3>${L("Why this status", "为什么是这个状态")}</h3>${items(r.reasons)}<p class="small">${RULE()[r.status]}</p>${r.notes.length ? `<h3>${L("Also worth knowing", "其他须知")}</h3>${items(r.notes)}` : ""}${t.interest ? `<p class="note">${t.interest === "launch" ? L("Launched through Cropwell: the project owner receives a part of every trade, usually 1%. It is rated by the same rules as every other token, and nobody at Cropwell checked it.", "通过 Cropwell 发行：项目方获得每笔交易的一部分，通常为 1%。它与其他代币使用相同的规则评定，Cropwell 未对其进行审查。") : L("Cropwell has an interest in this token: the project owner receives 0.70% of every trade on Pons. It is rated by the same rules as every other token.", "Cropwell 与该代币有利益关系：项目方获得 Pons 上每笔交易的 0.70%。它与其他代币使用相同的规则评定。")}</p>` : ""}</div>
      <div><dl class="kv">${p ? `<dt>${L("Buys and sales, 24 hours", "24 小时买入与卖出")}</dt><dd>${total == null ? "–" : `${num(p.h24.buys)} / ${num(p.h24.sells)}`}</dd><dt>${L("Buys and sales, 6 hours", "6 小时买入与卖出")}</dt><dd>${p.h6 ? `${num(p.h6.buys)} / ${num(p.h6.sells)}` : "–"}</dd><dt>${L("Volume, 24 hours", "24 小时交易额")}</dt><dd>${usd(p.volume24)}</dd><dt>${L("Money in the pool", "资金池规模")}</dt><dd>${usd(p.liquidity)}</dd><dt>${L("Pool age", "资金池创建时间")}</dt><dd>${p.created ? age((got.at - p.created) / 3600) : "–"}</dd><dt>${L("Pool", "资金池")}</dt><dd>${esc(p.dex)}${p.quote ? ` (${esc(p.quote)})` : ""}</dd>` : ""}</dl>
      <p class="hex">${esc(t.address)}</p><div class="row"><button type="button" class="btn ghost" data-copy="${esc(t.address)}">${L("Copy address", "复制地址")}</button>${link(`${c.scan}/token/${t.address}`, L("Explorer", "区块浏览器"))}${p ? link(`https://dexscreener.com/${Number(got.chain) === 8453 ? "base" : "robinhood"}/${p.id}`, "DEX Screener") : ""}</div>
      <p class="small">${p ? L(`Trading data: DEX Screener, largest pool only, read ${date(got.at)}.`, `交易数据：DEX Screener，仅最大资金池，读取于 ${date(got.at)}。`) : ""} ${t.scan ? L(`Contract scan: ${t.scan.by}, ${date(t.scan.at)}.`, `合约扫描：${t.scan.by}，${date(t.scan.at)}。`) : got.scanned ? L("Contract scan: no result.", "合约扫描：无结果。") : L(`Contract scan: not available on ${c.name}.`, `合约扫描：${c.name} 上不可用。`)}</p></div></div>`;
  }
  function row(t, r, got, open) {
    const p = t.pool, up = p && R.share(p.h24);
    return `<details class="tk" data-id="${esc(t.address)}"${open ? " open" : ""}><summary><span class="who"><b>${esc(t.symbol || "?")}</b><small>${esc(t.name || short(t.address))}</small></span><span class="st ${r.status}">${r.reasons[0][0] === "disagree" ? L("Sources disagree", "来源不一致") : STATUS()[r.status]}</span>
      <span class="n"><i>${L("Price", "价格")}</i>${usd(p?.price)}<small>${change(p?.change24)}</small></span><span class="n mix"><i>${L("Buys", "买入")}</i>${up == null ? "–" : `${pct(up)}<em aria-hidden="true"><u style="width:${up.toFixed(1)}%"></u></em>`}</span><span class="n"><i>${L("Volume", "交易额")}</i>${usd(p?.volume24)}</span><span class="n"><i>${L("Pool", "资金池")}</i>${usd(p?.liquidity)}</span></summary>${detail(t, r, got)}</details>`;
  }
  const SORT = { volume: (t) => t.pool?.volume24 ?? -1, liquidity: (t) => t.pool?.liquidity ?? -1, up: (t) => t.pool?.change24 ?? -1e9, down: (t) => -(t.pool?.change24 ?? 1e9), buys: (t) => R.share(t.pool?.h24) ?? -1 };

  function draw() {
    if (page.hidden) return;
    const got = S.got[S.chain], state = S.state[S.chain], names = STATUS(), options = (list, sel) => list.map(([k, t]) => `<option value="${k}"${k === sel ? " selected" : ""}>${t}</option>`).join("");
    $("#tk-nets").innerHTML = Object.entries(chains).reverse().map(([id, c]) => `<button type="button" data-net="${id}" aria-pressed="${id === S.chain}">${c.name}</button>`).join("");
    const all = (got?.tokens || []).map((t) => [t, rated(t, got.at)]), n = (s) => all.filter(([, r]) => r.status === s).length;
    $("#tk-status").innerHTML = options([["", L("All statuses", "全部状态")], ...Object.entries(names).map(([k, t]) => [k, `${t} (${n(k)})`])], S.status);
    $("#tk-sort").innerHTML = options([["volume", L("Most traded", "交易额最高")], ["liquidity", L("Largest pool", "资金池最大")], ["buys", L("Most buys", "买入占比最高")], ["up", L("Biggest rise", "涨幅最大")], ["down", L("Biggest fall", "跌幅最大")]], S.sort);
    $("#tk-find").placeholder = L("Name or 0x address", "名称或 0x 地址"); $("#tk-find").setAttribute("aria-label", L("Find a token", "查找代币"));
    const one = S.one; $("#tk-one").innerHTML = !one ? "" : `<div class="head"><h2>${L("The token you looked up", "你查询的代币")}</h2><a href="#tokens">${L("Close", "关闭")}</a></div>` + (one.got ? row(one.got.token, rated(one.got.token, one.got.at), one.got, true) : `<p>${one.error ? L("This token could not be read right now. Try again shortly.", "目前无法读取该代币，请稍后重试。") : L("Reading…", "读取中…")}</p>`);
    const word = S.find.trim().toLowerCase(), seen = all.filter(([t, r]) => (!S.status || r.status === S.status) && (!word || CWToken.isAddress(word) || `${t.symbol} ${t.name} ${t.address}`.toLowerCase().includes(word))).sort((a, b) => SORT[S.sort](b[0]) - SORT[S.sort](a[0]));
    $("#tk-list").innerHTML = !got ? `<p>${state === "error" ? L("The list could not be read right now. Try again shortly.", "目前无法读取列表，请稍后重试。") : L("Loading…", "加载中…")}</p>` : !seen.length ? `<p>${L("No token in this list matches. To look up any other token, paste its contract address.", "列表中没有匹配的代币。要查询其他代币，请粘贴其合约地址。")}</p>` : seen.map(([t, r]) => row(t, r, got, S.open.has(t.address))).join("");
    $("#tk-at").textContent = got ? L(`${all.length} tokens on ${chains[S.chain].name}, read ${date(got.at)}.`, `${chains[S.chain].name} 上的 ${all.length} 个代币，读取于 ${date(got.at)}。`) + (state === "error" ? " " + L("The latest update failed.", "最近一次更新失败。") : "") : "";
    // The limits in the explanation come from the rules themselves.
    $("#tk-risks").innerHTML = [L(`A contract scan cannot sell it, or loses more than ${M.tax}% to a tax, and few real sales show otherwise.`, `合约扫描无法卖出它，或交易税超过 ${M.tax}%，且几乎没有真实卖出能证明相反情况。`), L(`Over 24 hours it had at least ${M.noSellBuys} buys, and fewer than ${M.noSellShare}% of trades were sales, and no scan managed to sell it.`, `24 小时内至少有 ${M.noSellBuys} 笔买入，而卖出不足 ${M.noSellShare}%，且没有扫描成功卖出。`),
      L(`Its largest pool holds less than ${usd(M.thinPool)}, or less than ${usd(M.newPool)} while under ${M.newHours} hours old.`, `其最大资金池不足 ${usd(M.thinPool)}，或创建不足 ${M.newHours} 小时且不足 ${usd(M.newPool)}。`), L(`Its price fell ${M.crash}% or more in 24 hours.`, `其价格在 24 小时内下跌 ${M.crash}% 或以上。`), L("It copies the symbol of a listed token or of CWELL.", "它冒用了已列出代币或 CWELL 的符号。")].map((t) => `<li>${t}</li>`).join("");
    $("#tk-min").textContent = L(`A token needs at least ${M.trades24} trades in 24 hours, ${M.trades6} in 6 hours and ${usd(M.liquidity)} in its largest pool. Below that, the page says "Not enough data". When a scan and real trades contradict each other, it says "Sources disagree".`, `代币需要在 24 小时内至少有 ${M.trades24} 笔交易、6 小时内至少有 ${M.trades6} 笔，且最大资金池至少有 ${usd(M.liquidity)}。低于此标准时，本页显示“数据不足”；扫描结果与真实交易相互矛盾时，显示“来源不一致”。`);
    $("#tk-buy").textContent = RULE().buying.replace(/^(Rule: |规则：)/, "").replace(/^./, (m) => m.toUpperCase()); $("#tk-sell").textContent = RULE().selling.replace(/^(Rule: |规则：)/, "").replace(/^./, (m) => m.toUpperCase());
  }
  async function load() {
    const id = S.chain; if (S.state[id] === "busy" || (S.got[id] && Date.now() / 1000 - S.got[id].at < 300)) return;
    S.state[id] = "busy";
    try { const r = await fetch("/api/tokens?chain=" + id); if (!r.ok) throw new Error("HTTP " + r.status); S.got[id] = await r.json(); S.state[id] = "ok"; } catch { S.state[id] = "error"; }
    draw();
  }
  async function look(id, address) {
    const mine = S.one = { id, address }; draw();
    try { const r = await fetch("/api/swap?" + new URLSearchParams({ kind: "check", chain: id, address }), { cache: "no-store" }); if (!r.ok) throw new Error("HTTP " + r.status); mine.got = await r.json(); } catch { mine.error = true; }
    if (S.one === mine) draw();
  }
  function use(id) { S.chain = id; store.set("cw-tokens-net", id); draw(); load(); }

  $("#tk-nets").onclick = (e) => { const id = e.target.dataset.net; if (id) use(id); };
  $("#tk-status").onchange = (e) => { S.status = e.target.value; draw(); }; $("#tk-sort").onchange = (e) => { S.sort = e.target.value; draw(); };
  $("#tk-find").oninput = (e) => { S.find = e.target.value; const a = S.find.trim().toLowerCase(); if (CWToken.isAddress(a)) { S.find = e.target.value = ""; location.hash = `#tokens/${S.chain}/${a}`; } else draw(); };
  page.addEventListener("toggle", (e) => { const id = e.target.dataset?.id; if (id && e.target.closest("#tk-list")) S.open[e.target.open ? "add" : "delete"](id); }, true);
  page.addEventListener("click", async (e) => { const b = e.target.closest("[data-copy]"); if (!b) return; try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = L("Copied", "已复制"); } catch { getSelection().selectAllChildren(b.closest(".why").querySelector(".hex")); } });
  CW.listeners.push(draw);
  CW.showTokens = () => {
    const [, id, address] = location.hash.slice(1).split("/"), a = (address || "").toLowerCase(), ok = Object.hasOwn(chains, id || "") && CWToken.isAddress(a);
    if (ok && id !== S.chain) { S.chain = id; store.set("cw-tokens-net", id); }
    if (!ok) S.one = null; else if (S.one?.address !== a || S.one.id !== id) look(id, a);
    draw(); load();
  };
}
