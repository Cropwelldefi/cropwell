/* global ethers, CWMainnet, CWHl, CWChart, CWRoute */
// Perpetual futures on Hyperliquid: live market data, and orders that go straight from this browser to Hyperliquid.
// Cropwell holds no funds here. The rules for orders and signatures are in mainnet-hl.js, the chart is in chart.js.
{
  const CW = window.CW, { L, store } = CW, C = CWMainnet, X = C.perps, H = CWHl, R = CW.real, { S, esc, short } = R, $ = (s) => document.querySelector(s), root = $("#mainnet"), NET = "Mainnet";
  const FRAMES = { "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400 };
  const P = { coin: store.get("cw-perp") || "BTC", tf: "15m", side: "buy", kind: "market", usd: "", px: "", tp: "", sl: "", bracket: false, times: 2, tab: "pos", view: "book",
    meta: null, ctx: {}, book: null, trades: [], candles: [], acct: null, active: null, fees: null, feeOn: false, key: null, region: null, note: "", busy: false, live: false };
  const here = () => location.hash === "#futures" && !root.hidden, loc = () => CW.lang === "zh" ? "zh-CN" : "en-US";
  const coin = (name = P.coin) => P.meta?.universe.find((c) => c.name === name), index = (name) => P.meta.universe.findIndex((c) => c.name === name), ctx = () => P.ctx[P.coin];
  const num = (n, max = 2, min = 0) => Number(n).toLocaleString(loc(), { maximumFractionDigits: max, minimumFractionDigits: min }), usd = (n, d = 2) => (n < 0 ? "−$" : "$") + num(Math.abs(n), d, d), big = (n) => "$" + Number(n).toLocaleString(loc(), { notation: "compact", maximumSignificantDigits: 3 });
  const px = (n) => n == null || !Number.isFinite(Number(n)) ? "–" : Number(n).toLocaleString(loc(), Number(n) >= 1e4 ? { maximumFractionDigits: 1 } : { maximumSignificantDigits: 6 }), pct = (n, d = 2) => (n > 0 ? "+" : n < 0 ? "−" : "") + num(Math.abs(n), d, d) + "%", tone = (n) => n > 0 ? "up" : n < 0 ? "down" : "";
  const parse = (t) => { const s = String(t).trim().replace(",", "."); return /^\d*\.?\d+$|^\d+\.$/.test(s) ? Number(s) : null; };
  const pos = (name = P.coin) => P.acct?.assetPositions.map((x) => x.position).find((p) => p.coin === name), mid = () => { const b = P.book?.levels; return b?.[0][0] && b[1][0] ? (Number(b[0][0].px) + Number(b[1][0].px)) / 2 : Number(ctx()?.markPx) || null; };

  /* ---------- Hyperliquid ---------- */
  async function post(path, body) {
    const r = await fetch(X.http + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { http: r.status }); return r.json();
  }
  const info = (body) => post("/info", body);
  const SAY = (t) => /does not exist|Must deposit/i.test(t) ? L("Hyperliquid has no account for this wallet yet. Deposit USDC on Hyperliquid first.", "Hyperliquid 上还没有此钱包的账户。请先在 Hyperliquid 存入 USDC。")
    : /insufficient margin/i.test(t) ? L("Not enough free margin on Hyperliquid for this order.", "Hyperliquid 上的可用保证金不足。") : /could not immediately match/i.test(t) ? L("The price moved past your limit, so nothing was filled. Try again.", "价格已超出你的限制，未成交，请重试。")
    : L("Hyperliquid refused it: ", "Hyperliquid 已拒绝：") + t.slice(0, 200);
  const explain = (e) => e?.said ? SAY(e.said) : e?.unsure ? L("No answer came back, so we do not know whether it went through. Check your positions and orders before you try again.", "没有收到回复，无法确定是否成功。请先查看持仓和委托，再决定是否重试。") : e?.http || e?.name === "TimeoutError" || e instanceof TypeError ? L("Hyperliquid did not answer. Try again shortly.", "Hyperliquid 没有响应，请稍后重试。") : R.explain(e);

  // Called right before anything is signed or sent, so a button that slips through still does nothing.
  const gate = () => { if (X.open !== true) throw new Error(L("Trading is not open yet.", "交易尚未开放。")); };
  let last = 0; const nonce = () => (last = Math.max(Date.now(), last + 1));
  async function send(action, signature, n, expiresAfter) {
    gate(); let answer; try { answer = await post("/exchange", { action, nonce: n, signature, ...(expiresAfter && { expiresAfter }) }); } catch (e) { throw e.http && e.http < 500 ? e : Object.assign(new Error("unsure"), { unsure: true }); }
    const out = H.outcome(answer), bad = out.find((x) => x.error); if (bad && !out.some((x) => x.filled || x.resting)) throw Object.assign(new Error(bad.error), { said: bad.error });
    return out;
  }
  // Orders, cancels and leverage, signed with the trading key. An action that arrives a minute late is refused by Hyperliquid.
  async function act(action) {
    gate();
    const k = P.key; if (!k || k.user !== S.me.toLowerCase() || k.until < Date.now() + 60000) { P.key = null; throw new Error(L("Trading is no longer switched on. Switch it on again.", "交易授权已失效，请重新开启。")); }
    const n = nonce(), until = n + 60000, signature = await new ethers.Wallet(k.secret).signTypedData(...H.orderData(ethers, NET, action, n, until));
    return send(action, H.split(ethers, signature), n, until);
  }
  // What only the wallet itself can sign: approvals and withdrawals.
  async function approve(make) {
    gate();
    const chainId = Number((await S.signer.provider.getNetwork()).chainId), n = nonce(), action = make(chainId, n);
    return send(action, H.split(ethers, await S.signer.signTypedData(...H.plainData(action))), n);
  }

  /* ---------- the trading key: made here, kept here, never sent anywhere ---------- */
  const slot = () => "cw-perp-key-" + S.me.toLowerCase();
  function loadKey() { P.key = null; if (!S.me || !X.open) return; try { const k = JSON.parse(store.get(slot())); if (k?.until > Date.now() + 60000 && k.user === S.me.toLowerCase()) P.key = k; else if (k) dropKey(); } catch { /* unreadable: ask again */ } }
  function dropKey() { try { localStorage.removeItem(slot()); } catch { /* storage is off */ } P.key = null; }
  async function switchOn() {
    gate();
    const w = ethers.Wallet.createRandom(), until = Date.now() + X.keyDays * 864e5, user = S.me.toLowerCase();
    await approve((id, n) => H.keyAction(NET, id, w.address, X.keyName, until, n));
    P.key = { secret: w.privateKey, address: w.address, until, user }; store.set(slot(), JSON.stringify(P.key));
  }

  /* ---------- market data ---------- */
  let ws, tries = 0, beat, watching = "", retry;
  const subs = () => [{ type: "l2Book", coin: P.coin }, { type: "trades", coin: P.coin }, { type: "candle", coin: P.coin, interval: P.tf }, { type: "activeAssetCtx", coin: P.coin }];
  function open() {
    if (ws || !here()) return; clearTimeout(retry);
    const w = ws = new WebSocket(X.ws);
    w.onopen = () => { tries = 0; watching = ""; watch(); beat = setInterval(() => w.send('{"method":"ping"}'), 40000); };
    w.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } hear(m); };
    w.onclose = () => { clearInterval(beat); if (ws !== w) return; ws = null; P.live = false; watching = ""; if (here()) { status(); retry = setTimeout(open, Math.min(15000, 1000 * 2 ** tries++)); } };
  }
  function close() { const w = ws; ws = null; clearInterval(beat); clearTimeout(retry); P.live = false; watching = ""; w?.close(); }
  function watch() {
    if (ws?.readyState !== 1) return; const now = JSON.stringify(subs()); if (now === watching) return;
    for (const [method, list] of [["unsubscribe", JSON.parse(watching || "[]")], ["subscribe", subs()]]) for (const subscription of list) ws.send(JSON.stringify({ method, subscription }));
    watching = now;
  }
  let frame; const soon = () => { frame ||= requestAnimationFrame(() => { frame = null; if (here()) { market(); side(); chart(); figures(); } }); };
  function hear({ channel, data: d }) {
    if (channel === "l2Book" && d?.coin === P.coin) { P.book = d; if (!P.live) { P.live = true; status(); } }
    else if (channel === "trades" && Array.isArray(d)) P.trades = [...d.filter((t) => t.coin === P.coin).sort((a, b) => b.time - a.time), ...P.trades].slice(0, 24);
    else if (channel === "activeAssetCtx" && d?.coin === P.coin) P.ctx[P.coin] = { ...P.ctx[P.coin], ...d.ctx };
    else if (channel === "candle" && d?.s === P.coin && d.i === P.tf) { const c = P.candles, i = c.length - 1; if (i >= 0 && c[i].t === d.t) c[i] = d; else if (i < 0 || d.t > c[i].t) c.push(d); }
    else return;
    soon();
  }
  async function markets() {
    const [meta, list] = await info({ type: "metaAndAssetCtxs" }); P.meta = meta; meta.universe.forEach((c, i) => { P.ctx[c.name] = list[i]; });
    if (!coin() || coin().isDelisted) P.coin = "BTC"; P.times = Math.min(P.times, coin().maxLeverage);
  }
  async function candles() {
    const name = P.coin, tf = P.tf, end = Date.now(); P.candles = []; chart();
    const got = await info({ type: "candleSnapshot", req: { coin: name, interval: tf, startTime: end - FRAMES[tf] * 1000 * 300, endTime: end } }); if (name === P.coin && tf === P.tf) { P.candles = got; chart(); }
  }
  // Positions, orders and free margin, read for the connected wallet's address.
  async function account() {
    const user = S.me, name = P.coin; if (!user) { P.acct = P.active = null; return; }
    const [acct, orders, active, fees] = await Promise.all([info({ type: "clearinghouseState", user }), info({ type: "frontendOpenOrders", user }), info({ type: "activeAssetData", user, coin: name }), P.fees || info({ type: "userFees", user })]);
    if (user !== S.me) return; P.acct = { ...acct, orders }; P.fees = fees; if (name === P.coin) P.active = active;
  }
  // The project's fee can only be charged while its address meets Hyperliquid's minimum. Otherwise orders go without it.
  async function feeState() { if (!X.feeTenthBps) return; try { P.feeOn = Number((await info({ type: "clearinghouseState", user: C.fee.recipient })).marginSummary.accountValue) >= X.minBuilderUsd; } catch { P.feeOn = false; } }
  const fee = () => P.feeOn ? { b: C.fee.recipient, f: X.feeTenthBps } : null, feePct = () => P.feeOn ? X.feeTenthBps / 1000 : 0;
  const theirPct = (maker) => 100 * Number(P.fees?.[maker ? "userAddRate" : "userCrossRate"] ?? (maker ? 0.00015 : 0.00045));

  let who = "", loop, turn = 0;
  function sync() {
    const now = S.me || ""; if (now === who) return; who = now; P.acct = P.active = P.fees = null; P.note = ""; loadKey();
    if (now) account().catch((e) => { P.note = explain(e); }).then(() => { lists(); figures(); });
  }
  async function tick() { if (!here() || document.hidden) return; try { if (S.me && !P.busy) await account(); if (++turn % 6 === 0) await Promise.all([markets(), feeState()]); } catch { return; } if (here()) { lists(); figures(); market(); } }

  /* ---------- the order on screen ---------- */
  // Everything the form means right now, worked out in one place for the screen, the review and the order itself.
  function plan() {
    const c = coin(); if (!c) return null;
    const buy = P.side === "buy", limit = P.kind === "limit", m = mid(), at = limit ? Number(H.price(parse(P.px), c.szDecimals)) || null : m, held = pos(), worst = limit ? at : Number(H.price(m * (1 + (buy ? 1 : -1) * X.slippagePct / 100), c.szDecimals)) || null;
    const sz = at ? H.size(parse(P.usd) / at, c.szDecimals) : null, value = sz ? Number(sz) * at : 0, max = H.tierMax(c, P.meta.marginTables, value), cross = held?.leverage.type === "cross", times = held ? held.leverage.value : Math.min(P.times, c.maxLeverage);
    const avg = limit ? at : sz && H.fill(P.book?.levels[buy ? 1 : 0], Number(sz)), liq = at && !held ? H.liquidation({ buy, px: avg || at, times, max }) : null, free = P.active ? Number(P.active.availableToTrade[buy ? 0 : 1]) : null;
    const tp = P.bracket ? parse(P.tp) : null, sl = P.bracket ? parse(P.sl) : null, reduces = !!held && (Number(held.szi) > 0) !== buy;
    const maker = limit && (buy ? at < Number(P.book?.levels[1][0]?.px) : at > Number(P.book?.levels[0][0]?.px));
    let why = !at ? "price" : !sz ? "empty" : H.problem({ buy, px: at, usd: value, times, max: held ? times : max, free: reduces ? null : free, tp, sl, liq });
    if (!why && P.bracket && ((P.tp && tp == null) || (P.sl && sl == null))) why = "number"; if (!why && !limit && avg == null) why = "thin"; if (!why && !limit && (buy ? avg > worst : avg < worst)) why = "thin"; if (!why && P.bracket && held) why = "bracket";
    return { c, buy, limit, at, worst, sz, value, max, cross, times, avg, liq, free, tp, sl, held, reduces, maker, why, pay: fee(), margin: value / times, theirs: value * theirPct(maker) / 100, ours: value * feePct() / 100 };
  }
  const WHY = (p) => ({ price: P.kind === "limit" ? L("Enter a price.", "请输入价格。") : L("Waiting for the price.", "正在等待价格。"), empty: "", small: L("The smallest order is $10.", "最小委托为 10 美元。"), leverage: L(`At this size the highest leverage is ${p.max}x.`, `该数量下的最高杠杆为 ${p.max} 倍。`),
    funds: L(`This needs ${usd(p.margin)} of margin. You have ${usd(p.free || 0)} free on Hyperliquid.`, `需要 ${usd(p.margin)} 保证金，你在 Hyperliquid 的可用余额为 ${usd(p.free || 0)}。`), number: L("Enter the stop prices as numbers.", "止盈止损价格必须是数字。"),
    tp: p.buy ? L("Take profit must be above the price.", "止盈价必须高于当前价格。") : L("Take profit must be below the price.", "止盈价必须低于当前价格。"), sl: p.buy ? L("Stop loss must be below the price.", "止损价必须低于当前价格。") : L("Stop loss must be above the price.", "止损价必须高于当前价格。"),
    sl_late: L("You would be liquidated before this stop loss. Move it closer, or use less leverage.", "在触及该止损价之前你就会被强平。请拉近止损价或降低杠杆。"), thin: L(`Too large for the market: it would fill more than ${X.slippagePct}% away. Use a smaller size or a limit order.`, `数量过大：成交价会偏离超过 ${X.slippagePct}%。请减少数量或使用限价单。`),
    bracket: L("You already have a position in this market. Add take profit and stop loss to it on Hyperliquid.", "你在该市场已有持仓，请在 Hyperliquid 上为其设置止盈止损。") }[p.why] || "");

  async function work(label, job) {
    if (P.busy || !X.open) return; P.busy = true; P.note = ""; figures(); const x = R.note(label, L("Working…", "处理中…"));
    try { x.text = await job((t) => { x.text = t; R.log(); }) || L("Done", "已完成"); x.state = "ok"; } catch (e) { x.state = "bad"; x.text = P.note = explain(e); }
    R.log(); try { await account(); } catch { /* the old numbers stay; the timer tries again */ }
    P.busy = false; if (here()) { figures(); lists(); }
  }
  const told = (out) => { const f = out.find((x) => x.filled)?.filled, bad = out.find((x) => x.error); return (f ? L(`Filled ${f.totalSz} at ${px(f.avgPx)}`, `已成交 ${f.totalSz}，均价 ${px(f.avgPx)}`) : out.some((x) => x.resting) ? L("Order is waiting in the book", "委托已挂单") : L("Done", "已完成")) + (bad ? ". " + L("But a take profit or stop loss was refused: ", "但止盈或止损被拒绝：") + bad.error.slice(0, 120) : ""); };
  const box = $("#pick"), shut = () => { box.querySelector("[data-x]").onclick = () => box.close(); };

  function review() {
    const p = plan(); if (P.busy || !X.open || !p || p.why) return;
    const name = p.buy ? L("Long", "做多") : L("Short", "做空"), hour = 100 * Number(ctx()?.funding || 0), pays = (hour > 0) === p.buy;
    box.innerHTML = `<h3>${L("Check this order", "核对委托")}</h3><dl class="kv"><dt>${L("Order", "委托")}</dt><dd class="${p.buy ? "up" : "down"}">${name} ${esc(P.coin)}, ${p.limit ? L("limit", "限价") : L("market", "市价")}</dd><dt>${L("Size", "数量")}</dt><dd>${p.sz} ${esc(P.coin)} (${usd(p.value)})</dd>
      <dt>${p.limit ? L("Your price", "你的价格") : L("Expected price", "预计成交价")}</dt><dd>${px(p.avg)}</dd>${p.limit ? "" : `<dt>${L("Worst price allowed", "最差可接受价格")}</dt><dd>${px(p.worst)}</dd>`}<dt>${L("Leverage", "杠杆")}</dt><dd>${p.times}x, ${p.cross ? L("cross margin", "全仓") : L("isolated margin", "逐仓")}</dd>
      ${p.reduces ? "" : `<dt>${L("Margin you can lose", "可能损失的保证金")}</dt><dd>${usd(p.margin)}</dd>`}${p.liq != null ? `<dt>${L("Liquidation price, estimated", "强平价（估算）")}</dt><dd>${p.liq ? px(p.liq) : L("none", "无")}</dd>` : ""}
      ${p.tp ? `<dt>${L("Take profit at", "止盈价")}</dt><dd>${px(H.price(p.tp, p.c.szDecimals))}</dd>` : ""}${p.sl ? `<dt>${L("Stop loss at", "止损价")}</dt><dd>${px(H.price(p.sl, p.c.szDecimals))}</dd>` : ""}
      <dt>${L("Hyperliquid fee", "Hyperliquid 费用")}</dt><dd>${usd(p.theirs, 3)} (${num(theirPct(p.maker), 4)}%)</dd><dt>${L("Cropwell fee, to the project owner", "Cropwell 费用，归项目方")}</dt><dd>${P.feeOn ? `${usd(p.ours, 3)} (${feePct()}%)` : L("none right now", "目前不收取")}</dd>
      <dt>${L("Funding now, per hour", "当前资金费率（每小时）")}</dt><dd>${num(Math.abs(hour), 4)}%, ${!hour ? "–" : pays ? L("you pay", "你支付") : L("you receive", "你收取")}</dd></dl>
      <p class="small" style="margin-top:12px">${L("Fees are charged on the whole position when you open it and again when you close it. Stops close at the market, so the price can be worse than the one you set.", "费用按整个仓位计算，开仓和平仓各收一次。止盈止损以市价平仓，成交价可能比你设定的更差。")}</p>
      ${p.reduces ? `<p class="note">${L("This is against your open position. It closes some or all of it, and anything beyond that opens a position the other way.", "该委托与你的持仓方向相反。它会平掉部分或全部持仓，超出部分将反向开仓。")}</p>` : `<label class="tick"><input type="checkbox" id="x-sure"> ${L(`I can lose all of this margin, and quickly. ${p.times > 1 ? `A move of about ${num(100 / p.times - 50 / p.max, 1)}% against me closes the position.` : ""}`, `我可能很快损失全部保证金。${p.times > 1 ? `价格反向变动约 ${num(100 / p.times - 50 / p.max, 1)}% 即会被强平。` : ""}`)}</label>`}
      <button class="btn" data-ok${p.reduces ? "" : " disabled"}>${L("Send with real funds", "使用真实资金下单")}</button><button class="btn ghost" data-x>${L("Cancel", "取消")}</button>`;
    shut(); const ok = box.querySelector("[data-ok]"); if ($("#x-sure")) $("#x-sure").onchange = (e) => { ok.disabled = !e.target.checked; };
    const shown = P.coin; ok.onclick = () => { box.close(); if (shown !== P.coin) return; place(p); }; box.showModal();
  }
  function place(p) {
    const name = P.coin, asset = index(name), pay = p.pay;   // the fee that was on screen
    return work(`${p.buy ? L("Long", "做多") : L("Short", "做空")} ${p.sz} ${name}`, async (say) => {
      // A market price is only good for moments. If it has moved, the order goes no further than the limit that was on screen.
      if (pay && Number(await info({ type: "maxBuilderFee", user: S.me, builder: pay.b })) < pay.f) { say(L("Approve the Cropwell fee in your wallet", "请在钱包中授权 Cropwell 费用")); await approve((id, n) => H.feeAction(NET, id, pay.b, pay.f, n)); }
      if (!p.held && (P.active?.leverage.type !== "isolated" || P.active.leverage.value !== p.times)) await act(H.leverage(asset, p.times));
      const orders = [H.order({ asset, buy: p.buy, px: H.price(p.worst, p.c.szDecimals), sz: p.sz, tif: p.limit ? "Gtc" : "Ioc" })];
      for (const [kind, at] of [["tp", p.tp], ["sl", p.sl]]) if (at) orders.push(H.trigger({ asset, buy: !p.buy, at, sz: p.sz, kind, szDecimals: p.c.szDecimals }));
      const out = await act(H.place(orders, pay)); P.usd = P.tp = P.sl = ""; for (const id of ["#x-usd", "#x-tp", "#x-sl"]) if ($(id)) $(id).value = ""; return told(out);
    });
  }
  // Closing never opens anything: the order is marked reduce-only.
  async function closePos(name) {
    const h = pos(name), c = coin(name); if (!h || P.busy || !X.open) return; const buy = Number(h.szi) < 0, sz = h.szi.replace("-", ""), pay = fee();
    box.innerHTML = `<h3>${L(`Close ${esc(name)} position`, `平仓 ${esc(name)}`)}</h3><dl class="kv"><dt>${L("Size", "数量")}</dt><dd>${sz} ${esc(name)} (${usd(Number(h.positionValue))})</dd><dt>${L("Profit or loss now", "当前盈亏")}</dt><dd class="${tone(Number(h.unrealizedPnl))}">${usd(Number(h.unrealizedPnl))}</dd><dt>${L("Fees, about", "费用约")}</dt><dd>${usd(Number(h.positionValue) * (theirPct() + feePct()) / 100, 3)}</dd></dl><p class="small" style="margin-top:12px">${L(`Closes at the market, at most ${X.slippagePct}% from the current price.`, `以市价平仓，与当前价格最多相差 ${X.slippagePct}%。`)}</p><button class="btn" data-ok>${L("Close position", "平仓")}</button><button class="btn ghost" data-x>${L("Cancel", "取消")}</button>`;
    shut(); box.querySelector("[data-ok]").onclick = () => { box.close(); work(L(`Close ${sz} ${name}`, `平仓 ${sz} ${name}`), async () => {
      const b = (await info({ type: "l2Book", coin: name })).levels[buy ? 1 : 0][0], allowed = pay && Number(await info({ type: "maxBuilderFee", user: S.me, builder: pay.b })) >= pay.f;
      return told(await act(H.place([H.order({ asset: index(name), buy, px: H.price(Number(b.px) * (1 + (buy ? 1 : -1) * X.slippagePct / 100), c.szDecimals), sz, reduce: true, tif: "Ioc" })], allowed ? pay : null)));
    }); }; box.showModal();
  }
  function askKey() {
    if (!X.open) return;
    box.innerHTML = `<h3>${L("Switch on trading", "开启交易")}</h3><p style="margin-top:10px">${L("Your wallet approves a trading key that is made in this browser and stays here. It signs your orders, so your wallet does not have to ask each time.", "你的钱包将授权一个在此浏览器中生成并保存的交易密钥。它负责为委托签名，因此无需每次都在钱包中确认。")}</p>
      <ul class="risk"><li>${L("It can place and cancel orders. It cannot withdraw your money.", "它可以下单和撤单，但不能提取你的资金。")}</li><li>${L(`It stops working after ${X.keyDays} days, or when you switch it off here.`, `它在 ${X.keyDays} 天后失效，你也可以随时在此关闭。`)}</li><li>${L("Someone who gets into this browser could trade with it and lose your money. Do not use a shared device.", "能进入此浏览器的人可能用它交易并造成损失。请勿在公用设备上使用。")}</li></ul>
      <button class="btn" data-ok>${L("Approve in wallet", "在钱包中授权")}</button><button class="btn ghost" data-x>${L("Cancel", "取消")}</button>`;
    shut(); box.querySelector("[data-ok]").onclick = () => { box.close(); work(L("Switch on trading", "开启交易"), async (say) => { say(L("Waiting for approval in the wallet", "等待在钱包中确认")); await R.attach(); await switchOn(); }); }; box.showModal();
  }
  // Withdraws USDC from Hyperliquid to the connected wallet's own address. There is no field for another address.
  async function withdraw() {
    if (P.busy || !X.open) return; const user = S.me; P.note = ""; $("#x-hint").textContent = L("Reading your balance…", "正在读取余额…"); let free, spot;
    try {
      const [mode, perps, s] = await Promise.all([info({ type: "userAbstraction", user }), info({ type: "clearinghouseState", user }), info({ type: "spotClearinghouseState", user })]); spot = Number(s.balances?.find((b) => b.coin === "USDC")?.total || 0); free = H.withdrawable(mode, perps, s);
      if (!CWRoute.ordinary(await S.signer.provider.getCode(user))) throw new Error(L("This wallet is a smart contract and may not exist at the same address on Arbitrum. Withdraw on Hyperliquid's own site to an address you control there.", "此钱包是智能合约，在 Arbitrum 的相同地址上可能并不存在。请在 Hyperliquid 官网提取到你在该网络控制的地址。"));
    } catch (e) { P.note = explain(e); figures(); return; }
    figures(); if (user !== S.me || !here()) return;
    const most = Number(H.size(free, 2) || 0);
    box.innerHTML = `<h3>${L("Withdraw USDC", "提取 USDC")}</h3><div class="f"><header><label for="x-out">${L("Amount", "数量")}</label><span>${L("Available", "可提取")} ${usd(most)}</span></header><div><input id="x-out" inputmode="decimal" autocomplete="off" placeholder="0"><button type="button" id="x-all">${L("Max", "全部")}</button><b>USDC</b></div></div>
      <dl class="kv"><dt>${L("Hyperliquid's withdrawal fee", "Hyperliquid 提现费")}</dt><dd>${usd(X.withdrawFee)}</dd><dt>${L("You receive about", "约可收到")}</dt><dd id="x-net">–</dd><dt>${L("Cropwell fee", "Cropwell 费用")}</dt><dd>${L("none", "无")}</dd><dt>${L("Arrives on", "到账网络")}</dt><dd>Arbitrum One</dd></dl>
      <p class="small" style="margin-top:12px">${L("It goes to your own connected wallet, usually in about 5 minutes:", "资金将转入你自己已连接的钱包，通常约需 5 分钟：")}<br><b style="overflow-wrap:anywhere">${esc(user)}</b></p>
      <p class="small" style="margin-top:8px">${L("Your wallet must show the Arbitrum One network for you to see it. Money used as margin cannot be withdrawn.", "你需要在钱包中切换到 Arbitrum One 网络才能看到。作为保证金的资金无法提取。")}</p>${!most && spot ? `<p class="note">${L("Your USDC is in Hyperliquid's spot balance. Move it to the futures balance on Hyperliquid first.", "你的 USDC 在 Hyperliquid 现货余额中，请先在 Hyperliquid 划转到合约余额。")}</p>` : ""}
      <p class="hint" id="x-outhint" role="status"></p><button class="btn" data-ok disabled>${L("Withdraw", "提取")}</button><button class="btn ghost" data-x>${L("Cancel", "取消")}</button>`;
    const read = () => { const t = $("#x-out").value, n = parse(t), a = n && H.size(n, 2), v = Number(a || 0), over = v > most, small = !!t && v < X.withdrawMin; $("#x-net").textContent = v > X.withdrawFee && !over ? usd(v - X.withdrawFee) : "–"; $("#x-outhint").textContent = over ? L("That is more than you can withdraw.", "超过可提取金额。") : small ? L(`Enter at least ${X.withdrawMin} USDC.`, `请至少输入 ${X.withdrawMin} USDC。`) : ""; const ok = !over && !small && v > 0; box.querySelector("[data-ok]").disabled = !ok; return ok ? a : null; };
    shut(); $("#x-out").oninput = read; $("#x-all").onclick = () => { $("#x-out").value = H.size(most, 2) || ""; read(); };
    box.querySelector("[data-ok]").onclick = () => { const amount = read(); if (!amount) return; box.close(); work(L(`Withdraw ${amount} USDC`, `提取 ${amount} USDC`), async (say) => {
      say(L("Waiting for approval in the wallet", "等待在钱包中确认")); await R.attach(); if (S.me !== user) throw new Error(L("The wallet account changed. Start again.", "钱包账户已更改，请重新开始。"));
      await approve((id, n) => H.withdrawAction(NET, id, user, amount, n)); return L("Accepted. It should reach your wallet on Arbitrum One in about 5 minutes.", "已受理，预计约 5 分钟后到达你在 Arbitrum One 的钱包。");
    }); }; box.showModal();
  }
  function pickCoin() {
    const rows = (q) => P.meta.universe.filter((c) => !c.isDelisted && c.name.toLowerCase().includes(q)).sort((a, b) => P.ctx[b.name].dayNtlVlm - P.ctx[a.name].dayNtlVlm).slice(0, 60).map((c) => { const x = P.ctx[c.name], d = 100 * (x.markPx / x.prevDayPx - 1); return `<button type="button" data-c="${esc(c.name)}"><b>${esc(c.name)}</b><span>${px(x.markPx)}</span><span class="${tone(d)}">${pct(d)}</span><small>${L("max", "最高")} ${c.maxLeverage}x · ${big(x.dayNtlVlm)}</small></button>`; }).join("") || `<p>${L("No market with that name.", "没有该名称的市场。")}</p>`;
    box.innerHTML = `<h3>${L("Choose a market", "选择市场")}</h3><label class="sr" for="x-find">${L("Search", "搜索")}</label><input id="x-find" placeholder="${L("Search, for example ETH", "搜索，例如 ETH")}" autocomplete="off" style="width:100%;margin-top:12px"><div class="x-coins">${rows("")}</div><button class="btn ghost" data-x>${L("Close", "关闭")}</button>`;
    const wire = () => box.querySelectorAll("[data-c]").forEach((b) => { b.onclick = () => { box.close(); choose(b.dataset.c); }; });
    $("#x-find").oninput = (e) => { box.querySelector(".x-coins").innerHTML = rows(e.target.value.trim().toLowerCase()); wire(); }; shut(); wire(); box.showModal();
  }
  function choose(name) {
    if (P.busy) return; Object.assign(P, { coin: name, book: null, trades: [], candles: [], active: null, usd: "", px: "", tp: "", sl: "", note: "" }); P.times = Math.min(2, coin().maxLeverage); store.set("cw-perp", name); CW.drawFutures(); watch(); candles().catch(() => {}); if (S.me) account().then(figures, () => {});
  }

  /* ---------- screen ---------- */
  function status() { const el = $("#x-live"); if (el) { el.textContent = P.live ? L("Live", "实时") : L("Connecting…", "正在连接…"); el.className = P.live ? "on" : ""; } }
  function market() {
    const x = ctx(); if (!x || !$("#x-stats")) return; const d = 100 * (x.markPx / x.prevDayPx - 1), f = 100 * Number(x.funding);
    $("#x-price").textContent = px(x.markPx); $("#x-price").className = tone(d);
    $("#x-stats").innerHTML = [[L("24h change", "24 小时涨跌"), `<b class="${tone(d)}">${pct(d)}</b>`], [L("24h volume", "24 小时成交额"), big(x.dayNtlVlm)], [L("Open interest", "未平仓量"), big(x.openInterest * x.markPx)], [L("Funding per hour", "每小时资金费率"), pct(f, 4)]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  }
  function side() {
    const el = $("#x-side"); if (!el) return;
    if (P.view === "trades") { el.innerHTML = P.trades.length ? `<table><thead><tr><th>${L("Price", "价格")}</th><th>${L("Size", "数量")}</th><th>${L("Time", "时间")}</th></tr></thead><tbody>${P.trades.slice(0, 20).map((t) => `<tr><td class="${t.side === "B" ? "up" : "down"}">${px(t.px)}</td><td>${num(t.sz, 5)}</td><td>${new Date(t.time).toLocaleTimeString(loc(), { hour12: false })}</td></tr>`).join("")}</tbody></table>` : `<p class="small">…</p>`; return; }
    const b = P.book?.levels; if (!b?.[0].length || !b[1].length) { el.innerHTML = `<p class="small">…</p>`; return; }
    const n = 9, sum = (l) => { let t = 0; return l.slice(0, n).map((x) => [x.px, x.sz, t += Number(x.sz)]); }, bids = sum(b[0]), asks = sum(b[1]), most = Math.max(bids.at(-1)[2], asks.at(-1)[2]);
    const row = (c) => ([p, s, t]) => `<tr class="${c}" style="--w:${(100 * t / most).toFixed(1)}%"><td class="${c}">${px(p)}</td><td>${num(s, 5)}</td><td>${num(t, 5)}</td></tr>`, gap = asks[0][0] - bids[0][0];
    el.innerHTML = `<table><thead><tr><th>${L("Price", "价格")}</th><th>${L("Size", "数量")}</th><th>${L("Total", "累计")}</th></tr></thead><tbody>${asks.toReversed().map(row("down")).join("")}<tr class="gap"><td colspan="3">${L("Spread", "价差")} ${px(gap)} (${num(100 * gap / asks[0][0], 3)}%)</td></tr>${bids.map(row("up")).join("")}</tbody></table>`;
  }
  const chart = () => { const el = $("#x-chart"); if (el) { const h = pos(); CWChart.draw(el, { candles: P.candles, step: FRAMES[P.tf] * 1000, format: px, locale: loc(), lines: h ? [{ at: Number(h.entryPx), text: L("Entry", "开仓价") }, ...(h.liquidationPx ? [{ at: Number(h.liquidationPx), text: L("Liquidation", "强平价"), bad: true }] : [])] : [] }); } };
  // The numbers under the form. Runs on every price change, so it never redraws the inputs.
  function figures() {
    const go = $("#x-go"), p = plan(); if (!go || !p) return; const shutOut = S.me && P.region && !P.region.futures && !p.reduces, ready = S.me && P.key, held = p.held;
    $("#x-free").textContent = S.me && p.free != null ? usd(p.free) : "–"; $("#x-size").textContent = p.sz ? `${p.sz} ${P.coin}` : "–";
    $("#x-info").innerHTML = `<dt>${L("Margin needed", "所需保证金")}</dt><dd>${p.sz ? usd(p.margin) : "–"}</dd><dt>${L("Liquidation price, estimated", "强平价（估算）")}</dt><dd>${held ? L("see your position", "见持仓") : p.sz && p.liq != null ? p.liq ? px(p.liq) : L("none", "无") : "–"}</dd><dt>${L("Hyperliquid fee", "Hyperliquid 费用")}</dt><dd>${num(theirPct(p.maker), 4)}%</dd><dt>${L("Cropwell fee, to the project owner", "Cropwell 费用，归项目方")}</dt><dd>${P.feeOn ? feePct() + "%" : L("none right now", "目前不收取")}</dd>`;
    $("#x-lev").max = p.c.maxLeverage; $("#x-lev").value = p.times; $("#x-levn").textContent = p.times + "x"; $("#x-lev").disabled = !!held || P.busy; $("#x-levnote").textContent = held ? L("Set by your open position.", "由当前持仓决定。") : p.times > 10 ? L("Very high: a small move can take all of your margin.", "杠杆很高：小幅波动就可能损失全部保证金。") : "";
    $("#x-hint").textContent = P.note || (shutOut ? P.region.known ? L("New positions are not available where you are. You can still close positions and cancel orders.", "你所在地区无法开新仓，但仍可平仓和撤单。") : L("We could not tell where you are, so new positions are off. Reload to try again.", "无法确定你所在的地区，因此暂停开仓。请刷新重试。") : S.me ? WHY(p) : "");
    go.textContent = !S.me ? L("Connect wallet", "连接钱包") : P.busy ? L("Working…", "处理中…") : !P.key ? L("Switch on trading", "开启交易") : p.buy ? L("Review long", "核对做多") : L("Review short", "核对做空"); go.className = "btn big " + (ready ? p.buy ? "" : "short" : "");
    go.disabled = P.busy || (S.me && (shutOut || !P.region)) || (ready && !!(p.why)); $("#x-off").hidden = !ready; $("#x-wd").hidden = !S.me; $("#x-wd").disabled = P.busy; if (ready) $("#x-until").textContent = L(`Trading is on until ${new Date(P.key.until).toLocaleDateString(loc())}.`, `交易已开启，有效期至 ${new Date(P.key.until).toLocaleDateString(loc())}。`);
    const empty = S.me && P.acct && !Number(P.acct.marginSummary.accountValue) && !(p.free > 0); $("#x-fund").hidden = !empty;
    if (!X.open) { go.textContent = L("Trading is not open yet", "交易尚未开放"); go.className = "btn big"; go.disabled = true; $("#x-wd").hidden = $("#x-off").hidden = $("#x-fund").hidden = true; $("#x-hint").textContent = P.note; }
  }
  function lists() {
    const el = $("#x-list"); if (!el) return; const a = P.acct, none = (t) => `<p class="small">${t}</p>`;
    if (!S.me) { el.innerHTML = none(L("Connect a wallet to see your positions.", "连接钱包以查看持仓。")); return; } if (!a) { el.innerHTML = none("…"); return; }
    const off = P.busy || !P.key ? " disabled" : "";
    if (P.tab === "pos") el.innerHTML = a.assetPositions.length ? `<div class="x-rows">${a.assetPositions.map(({ position: h }) => { const long = Number(h.szi) > 0, g = Number(h.unrealizedPnl); return `<article><h4>${esc(h.coin)} <span class="${long ? "up" : "down"}">${long ? L("Long", "做多") : L("Short", "做空")} ${h.leverage.value}x</span></h4><dl><div><dt>${L("Size", "数量")}</dt><dd>${esc(h.szi.replace("-", ""))} (${usd(Number(h.positionValue))})</dd></div><div><dt>${L("Entry", "开仓价")}</dt><dd>${px(h.entryPx)}</dd></div><div><dt>${L("Liquidation", "强平价")}</dt><dd>${h.liquidationPx ? px(h.liquidationPx) : L("none", "无")}</dd></div><div><dt>${L("Margin", "保证金")}</dt><dd>${usd(Number(h.marginUsed))}</dd></div><div><dt>${L("Profit or loss", "盈亏")}</dt><dd class="${tone(g)}">${usd(g)} (${pct(100 * Number(h.returnOnEquity), 1)})</dd></div></dl><button class="btn ghost" type="button" data-close-pos="${esc(h.coin)}"${off}>${L("Close", "平仓")}</button></article>`; }).join("")}</div>` : none(L("No open positions.", "暂无持仓。"));
    else el.innerHTML = a.orders.length ? `<div class="x-rows">${a.orders.map((o) => `<article><h4>${esc(o.coin)} <span class="${o.side === "B" ? "up" : "down"}">${o.side === "B" ? L("Buy", "买入") : L("Sell", "卖出")}</span></h4><dl><div><dt>${L("Type", "类型")}</dt><dd>${esc(o.orderType)}</dd></div><div><dt>${L("Size", "数量")}</dt><dd>${Number(o.sz) ? esc(o.sz) : L("whole position", "全部持仓")}</dd></div><div><dt>${L("Price", "价格")}</dt><dd>${px(o.isTrigger ? o.triggerPx : o.limitPx)}</dd></div></dl><button class="btn ghost" type="button" data-cancel="${o.oid}" data-coin="${esc(o.coin)}"${off}>${L("Cancel order", "撤单")}</button></article>`).join("")}</div>` : none(L("No open orders.", "暂无委托。"));
    if (off && X.open && !P.busy && (a.assetPositions.length || a.orders.length)) el.insertAdjacentHTML("beforeend", none(L("Switch on trading to close or cancel from here.", "开启交易后即可在此平仓或撤单。")));
    el.querySelectorAll("[data-close-pos]").forEach((b) => { b.onclick = () => closePos(b.dataset.closePos); });
    el.querySelectorAll("[data-cancel]").forEach((b) => { b.onclick = () => work(L(`Cancel ${b.dataset.coin} order`, `撤销 ${b.dataset.coin} 委托`), async () => { await act(H.cancel(index(b.dataset.coin), Number(b.dataset.cancel))); return L("Cancelled", "已撤销"); }); });
    $("#x-npos").textContent = a.assetPositions.length || ""; $("#x-nord").textContent = a.orders.length || "";
  }
  const seg = (name, list, now) => `<div class="seg" role="group">${list.map(([k, t]) => `<button type="button" data-${name}="${k}" aria-pressed="${k === now}">${t}</button>`).join("")}</div>`;
  const field = (id, label, value, unit, extra = "") => `<div class="f"><header><label for="${id}">${label}</label>${extra}</header><div><input id="${id}" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(value)}"><b>${unit}</b></div></div>`;
  CW.drawFutures = () => {
    sync();
    root.innerHTML = `<div class="bar"><h1 class="h2">${L("Futures on mainnet", "主网永续合约")}</h1><div class="ctl"><button class="btn" id="m-wallet" type="button">${S.me ? short(S.me) : L("Connect wallet", "连接钱包")}</button></div></div>
      <p class="note" style="margin:0 0 14px;max-width:none">${!X.open ? L("<b>Trading is not open yet.</b> Prices, charts and the order book are live from Hyperliquid. You cannot place orders, deposit or withdraw here.", "<b>交易尚未开放。</b>价格、图表和订单簿为 Hyperliquid 的实时数据。目前无法在此下单、存款或提款。") : L("Real money. Leverage can take your whole margin within minutes. Orders run on Hyperliquid, and Cropwell never holds your funds.", "真实资金。杠杆可能在几分钟内耗尽你的全部保证金。委托在 Hyperliquid 上执行，Cropwell 从不保管你的资金。")}</p>
      <div class="x-top panel"><button class="x-coin" id="x-coin" type="button"><b>${esc(P.coin)}</b><span>${L("Change market", "切换市场")}</span></button><strong id="x-price">–</strong><dl id="x-stats"></dl><span id="x-live"></span></div>
      <div class="x-grid"><section class="panel x-main"><div class="x-head"><h2 class="sr">${L("Price chart", "价格图表")}</h2>${seg("tf", Object.keys(FRAMES).map((k) => [k, k]), P.tf)}<output id="x-ohlc"></output></div><canvas id="x-chart" role="img" aria-label="${L(`Price chart for ${esc(P.coin)}`, `${esc(P.coin)} 价格图表`)}"></canvas></section>
      <section class="panel x-book">${seg("view", [["book", L("Order book", "订单簿")], ["trades", L("Trades", "成交")]], P.view)}<div id="x-side"></div></section>
      <section class="panel x-form"><h2 class="sr">${L("New order", "新委托")}</h2><div class="x-sides" role="group"><button type="button" data-side="buy" aria-pressed="${P.side === "buy"}">${L("Long", "做多")}</button><button type="button" data-side="sell" aria-pressed="${P.side === "sell"}">${L("Short", "做空")}</button></div>
        ${seg("kind", [["market", L("Market", "市价")], ["limit", L("Limit", "限价")]], P.kind)}
        ${P.kind === "limit" ? field("x-px", L("Price", "价格"), P.px, "USD", `<button type="button" class="plain" id="x-mid">${L("Use current", "使用当前价")}</button>`) : ""}
        ${field("x-usd", L("Position size", "仓位大小"), P.usd, "USD", `<span id="x-size">–</span>`)}
        <div class="x-lev"><header><label for="x-lev">${L("Leverage", "杠杆")}</label><b id="x-levn"></b></header><input id="x-lev" type="range" min="1" max="${coin()?.maxLeverage || 1}" step="1" value="${P.times}"><span class="small" id="x-levnote"></span></div>
        <label class="tick"><input type="checkbox" id="x-bracket"${P.bracket ? " checked" : ""}> ${L("Take profit and stop loss", "止盈和止损")}</label>${P.bracket ? `<div class="x-two">${field("x-tp", L("Take profit", "止盈价"), P.tp, "USD")}${field("x-sl", L("Stop loss", "止损价"), P.sl, "USD")}</div>` : ""}
        <dl class="kv"><dt>${L("Free on Hyperliquid", "Hyperliquid 可用余额")}</dt><dd id="x-free">–</dd></dl><button class="plain x-wd" id="x-wd" type="button" hidden>${L("Withdraw USDC", "提取 USDC")}</button><dl class="kv" id="x-info" style="margin-top:10px"></dl>
        <p class="note" id="x-fund" hidden>${L("Your Hyperliquid account is empty.", "你的 Hyperliquid 账户为空。")} <a href="${X.app}" target="_blank" rel="noreferrer">${L("Deposit USDC on Hyperliquid", "在 Hyperliquid 存入 USDC")}</a></p>
        <p class="hint" id="x-hint" role="status"></p><div class="acts"><button id="x-go" type="button" class="btn big" disabled>${X.open ? L("Connecting…", "正在连接…") : L("Trading is not open yet", "交易尚未开放")}</button></div><p class="small" id="x-off" hidden style="margin-top:10px"><span id="x-until"></span> <button class="plain" id="x-stop" type="button">${L("Switch off", "关闭")}</button></p></section>
      <section class="panel x-mine"><div class="seg" role="group"><button type="button" data-tab="pos" aria-pressed="${P.tab === "pos"}">${L("Positions", "持仓")} <span id="x-npos"></span></button><button type="button" data-tab="ord" aria-pressed="${P.tab === "ord"}">${L("Open orders", "当前委托")} <span id="x-nord"></span></button></div><div id="x-list"></div></section>
      <section class="panel x-log"><h3>${L("Activity", "操作记录")}</h3><div id="m-log"></div></section>
      <section class="panel x-risk"><h3>${L("Before you trade", "交易前请了解")}</h3><ul class="risk"><li>${L("A perpetual future has no end date. You hold a contract on the price, not the coin itself.", "永续合约没有到期日。你持有的是价格合约，而不是代币本身。")}</li><li>${L("When the price reaches the liquidation price, Hyperliquid closes the position and your margin is gone.", "价格触及强平价时，Hyperliquid 会强制平仓，你将失去保证金。")}</li><li>${L("Funding is paid between longs and shorts every hour, and can cost more than the trading fee.", "多空双方每小时互付资金费，其成本可能超过交易手续费。")}</li><li>${L("Hyperliquid runs the exchange and holds the deposits. If it fails, Cropwell cannot get your money back.", "交易所由 Hyperliquid 运营并保管存款。如其出现故障，Cropwell 无法取回你的资金。")}</li><li>${L("Hyperliquid receives your wallet address and orders. New positions are closed to visitors from the US, Ontario, the UK, mainland China and sanctioned places. Check your local rules.", "Hyperliquid 会收到你的钱包地址和委托。美国、安大略省、英国、中国内地及受制裁地区的访问者无法开新仓。请了解当地规定。")}</li></ul></section></div>`;
    const on = (sel, f) => root.querySelectorAll(sel).forEach((b) => { b.onclick = () => { if (!P.busy) f(b.dataset); }; }), again = () => { P.note = ""; CW.drawFutures(); };
    $("#m-wallet").onclick = R.choose; $("#x-coin").onclick = () => { if (P.meta) pickCoin(); };
    on("[data-tf]", (d) => { P.tf = d.tf; again(); watch(); candles().catch(() => {}); }); on("[data-view]", (d) => { P.view = d.view; again(); }); on("[data-tab]", (d) => { P.tab = d.tab; again(); }); on("[data-side]", (d) => { P.side = d.side; again(); });
    on("[data-kind]", (d) => { P.kind = d.kind; if (d.kind === "limit" && !P.px && mid()) P.px = H.price(mid(), coin().szDecimals); again(); });
    for (const [id, k] of [["#x-usd", "usd"], ["#x-px", "px"], ["#x-tp", "tp"], ["#x-sl", "sl"]]) if ($(id)) $(id).oninput = (e) => { P[k] = e.target.value; P.note = ""; figures(); };
    if ($("#x-mid")) $("#x-mid").onclick = () => { if (mid()) { P.px = $("#x-px").value = H.price(mid(), coin().szDecimals); figures(); } };
    $("#x-lev").oninput = (e) => { P.times = Number(e.target.value); figures(); }; $("#x-bracket").onchange = (e) => { P.bracket = e.target.checked; again(); };
    $("#x-go").onclick = () => { P.note = ""; !S.me ? R.choose() : P.key ? review() : askKey(); }; $("#x-wd").onclick = withdraw; $("#x-stop").onclick = () => { dropKey(); again(); };
    CWChart.hover($("#x-chart"), (c) => { $("#x-ohlc").textContent = c ? `${new Date(c.t).toLocaleString(loc(), { dateStyle: "short", timeStyle: "short" })}  ${L("O", "开")} ${px(c.o)}  ${L("H", "高")} ${px(c.h)}  ${L("L", "低")} ${px(c.l)}  ${L("C", "收")} ${px(c.c)}` : ""; }, chart);
    status(); market(); side(); chart(); figures(); lists(); R.log(); start();
  };
  let started;
  function start() {
    open(); loop ||= setInterval(tick, 5000);
    if (started && P.meta) return; if (started === "now") return; started = "now";
    fetch("/api/swap?kind=region", { cache: "no-store" }).then((r) => r.json()).then((x) => { P.region = { futures: x.futures === true, known: x.known === true }; }, () => { P.region = { futures: false, known: false }; }).then(figures);
    Promise.all([markets(), feeState()]).then(() => { started = "yes"; P.note = ""; if (here()) { CW.drawFutures(); watch(); } return candles(); }).catch((e) => { started = null; P.note = explain(e); if (here()) $("#x-hint").textContent = P.note; setTimeout(() => { if (here() && !P.meta) start(); }, 8000); });
  }
  addEventListener("hashchange", () => { if (location.hash !== "#futures") { close(); clearInterval(loop); loop = null; } });
  addEventListener("resize", () => { if (here()) chart(); });
}
