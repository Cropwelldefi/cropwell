/* global ethers, CWMainnet, CWLp, CWToken */
// Liquidity with real money: straight into Uniswap v3 from the user's wallet. Cropwell holds nothing.
{
  const CW = window.CW, { L } = CW, R = CW.real, { S, esc, short } = R, $ = (s) => document.querySelector(s), root = $("#mainnet");
  // A deposit or withdrawal is called off when the price moves more than this first.
  // The main assets get 1%. Meme and other tokens move faster, so 3%.
  const FEE = CWMainnet.lpFeeBps, FACTORS = [0, 2, 1.25], T = CWToken;
  const P = { pool: 0, factor: 0, side: "eth", text: "", state: null, list: null, more: false, other: 0, failed: 0, paste: "", pasteNote: "", all: false, by: "size" };
  // Tokens this visitor pasted, with their Uniswap pools, kept in this browser per network. A pasted token's key is its address.
  const mine = {}, scans = {};
  try {
    for (const [id, list] of Object.entries(JSON.parse(CW.store.get("cw-pools") || "{}"))) if (CWMainnet.chains[id]?.lp) mine[id] = list.filter((t) => T.isAddress(t.address) && Number.isInteger(t.dec) && t.dec >= 0 && t.dec <= 36 && Array.isArray(t.pools)).slice(0, 20)
      .map((t) => ({ address: t.address.toLowerCase(), dec: t.dec, sym: T.clean(t.sym, 16), name: T.clean(t.name, 40), pools: t.pools.filter((p) => T.isAddress(p.address) && Number.isInteger(p.fee)).map((p) => ({ fee: p.fee, address: p.address })) })).filter((t) => t.pools.length);
  } catch { /* unreadable: start empty */ }
  const own = () => mine[S.chain] ||= [], keep = () => CW.store.set("cw-pools", JSON.stringify(mine));
  // The network with this visitor's own tokens and pools added after the listed ones.
  const net = () => { const c = R.chain(); return { ...c, lp: { ...c.lp, tokens: { ...c.lp.tokens, ...Object.fromEntries(own().map((t) => [t.address, t])) }, pools: [...c.lp.pools, ...own().flatMap((t) => t.pools.map((p) => ({ ...p, token: t.address })))] } }; };
  const info = (k) => CWLp.meta(net(), k), wild = (p) => CWLp.wild(net(), p), slip = (p) => wild(p) ? 300 : 100;
  const nm = (k) => T.isAddress(k) ? `${info(k)?.sym || "?"} (${short(ethers.getAddress(k))})` : k;
  const loc = () => CW.lang === "zh" ? "zh-CN" : "en-US", lp = () => net().lp, pool = () => lp().pools[P.pool] || lp().pools[0], sym = (side, p = pool()) => side === "eth" ? "ETH" : p.token, dec = (k) => info(k).dec;
  const num = (n, d = 6) => n && n < 1 ? n.toLocaleString(loc(), { maximumSignificantDigits: d }) : n.toLocaleString(loc(), { maximumFractionDigits: d });
  const show = (x, k, d) => num(Number(ethers.formatUnits(x, dec(k))), d) + " " + nm(k), pct = (n) => n.toLocaleString(loc(), { maximumFractionDigits: 2 }) + "%", feePct = (p) => pct(p.fee / 10000);
  const at = () => ({ ethers, chain: net(), runner: S.signer, me: S.me });
  // Both amounts of a position, each with its own name. `s` says which of the two is ETH.
  const both = (pair, s, d = 6) => { const eth = show(pair[s.ethIs], "ETH", d), tok = show(pair[1 - s.ethIs], s.pool.token, d); return `${eth} + ${tok}`; };
  // Price of one ETH in the other token, from the square root the pool stores.
  const priceOf = (root96, s) => { const r = (Number(root96) / 2 ** 96) ** 2 * 10 ** (dec(s.ethIs ? s.pool.token : "WETH") - dec(s.ethIs ? "WETH" : s.pool.token)); return s.ethIs ? 1 / r : r; };
  const amount = () => { const t = P.text.trim().replace(",", "."), d = dec(sym(P.side)); if (!/^\d*\.?\d*$/.test(t) || !/\d/.test(t) || (t.split(".")[1] || "").length > d) return null; const x = ethers.parseUnits(t.replace(/\.$/, "") || "0", d); return x > 0n ? x : null; };
  // Leaves a little ETH for the network cost.
  const limit = (side) => { const b = S.bal[sym(side)]; if (b == null) return null; const keep = side === "eth" ? 5n * 10n ** 14n : 0n; return b > keep ? b - keep : 0n; };
  const split = () => { const a = amount(); return a && P.state ? CWLp.split({ state: P.state, factor: P.factor, side: P.side, amount: a }) : null; };
  const pays = (x, side) => x.pay[side === "eth" ? P.state.ethIs : 1 - P.state.ethIs];

  const WHY = () => ({
    "price is jumping": L("The pool's price is far from its average of the last ten minutes. Wait until it settles. Nothing was sent.", "池中价格与过去十分钟的均价相差较大，请等价格稳定后再试。未发送任何交易。"),
    "no price history": L("This pool keeps too little price history, so its price cannot be checked. Choose another pool. Nothing was sent.", "该资金池保存的价格记录太少，无法核对价格。请选择其他资金池。未发送任何交易。"),
    "too small": L("That amount is too small.", "数量太小。"), "nothing to take out": L("There are no fees to collect yet.", "暂无可领取的手续费。"),
  });
  const explain = (e, p = pool()) => {
    if (e?.code === "UNSAFE_LP") return WHY()[e.why] || L("Stopped: the pool does not look as expected.", "已停止：资金池与预期不符。");
    if (e?.dry) return L(`The network says this would fail. The price may have moved more than ${pct(slip(p) / 100)}, or you need a little more ETH for the network cost. Check it again. Nothing was sent.`, `网络提示该交易会失败。价格可能已变动超过 ${pct(slip(p) / 100)}，或你需要更多 ETH 支付网络费用。请重新核对。未发送该交易。`);
    return R.explain(e);
  };

  /* ---------- data ---------- */
  // The shared list of balances covers the main assets. This adds the chosen pool's token.
  async function extra() { const k = pool().token; if (wild(pool())) { const b = await new ethers.Contract(info(k).address, CWLp.TOKEN, S.signer).balanceOf(S.me); if (k === pool().token) S.bal[k] = b; } }
  const balances = async () => { await R.balances(); await extra(); };
  // What the public scan says about a token, asked once per visit.
  const scan = (k) => scans[S.chain + k] ||= R.lookUp(info(k).address.toLowerCase()).then((x) => x.error ? { scan: null } : x, () => ({ scan: null }));
  // Uniswap v3 miscounts tokens that tax transfers or change balances, and a token that cannot be sold would trap the deposit.
  // Listed bridged tokens, such as AAVE on Base, carry the last sign too because their bridge can mint and burn. There it is only a warning.
  const blocked = (x, k) => { const s = x.scan; return !s ? "" : s.flags.includes("honeypot") ? L("The scan says this token probably cannot be sold, so deposits are off here.", "扫描显示该代币很可能无法卖出，因此已关闭存入。") : s.buyTax || s.sellTax ? L("This token takes a tax on transfers. Uniswap v3 cannot handle that, so deposits are off here.", "该代币会对转账收税，Uniswap v3 不支持，因此已关闭存入。") : T.isAddress(k) && s.flags.includes("balance_change") ? L("The owner of this token can change how much you hold, so deposits are off here.", "该代币的所有者可以更改你的持有数量，因此已关闭存入。") : ""; };
  // Yesterday's trading and the money in each listed pool, per network, read again after ten minutes.
  const past = {};
  async function rates() {
    const id = S.chain; if (past[id]?.at > Date.now() - 600000) return table();
    past[id] = { at: Date.now(), pools: past[id]?.pools }; table();
    try { const r = await fetch("/api/pools?chain=" + id); if (!r.ok) throw new Error("HTTP " + r.status); past[id].pools = (await r.json()).pools; } catch { past[id].at = 0; }
    past[id].done = true; if (id === S.chain) { table(); paint(); }
  }
  const day = (p) => past[S.chain]?.pools?.[p.address.toLowerCase()], aprOf = (p) => { const d = day(p); return d ? CWLp.feeApr({ ...d, fee: p.fee, feeBps: FEE }) : null; };
  const aprText = (p) => { const x = aprOf(p); return x != null ? (x * 100).toLocaleString(loc(), { maximumFractionDigits: x < 1 ? 1 : 0 }) + "%" : past[S.chain]?.done || T.isAddress(p.token) ? L("not available", "暂无") : "…"; };
  let turn = 0;
  async function load() {
    if (!S.me) return;
    const now = ++turn, [state, found] = await Promise.all([CWLp.read({ ...at(), pool: pool() }), CWLp.positions(at()), extra()]);
    if (now === turn) Object.assign(P, { state, list: found.list, more: found.more, other: found.other, failed: found.failed });
  }
  let seen = "";
  function sync() {
    const now = S.me ? [S.chain, S.me, pool().address].join() : ""; if (now === seen) return;
    seen = now; P.state = null; if (!now) P.list = null;
    if (now) load().catch((e) => { S.note = explain(e); }).then(() => { list(); paint(); });
  }

  /* ---------- review and send ---------- */
  async function dry(plan) { try { return await CWLp.prepare({ ...at(), plan, recipient: CWMainnet.fee.recipient }); } catch (e) { throw ["UNSAFE_LP", "INSUFFICIENT_FUNDS"].includes(e.code) ? e : Object.assign(new Error("dry"), { dry: true }); } }
  async function review(make, sheet, p = pool()) {
    if (S.busy) return;
    S.busy = true; S.note = ""; paint();
    try {
      await R.attach(); await balances(); const plan = await make();
      if (!plan.approve) await dry(plan);
      S.busy = false; paint(); sheet(plan);
    } catch (e) { S.busy = false; S.note = explain(e, p); paint(); $("#p-hint")?.scrollIntoView({ block: "center" }); }
  }
  const less = (s, a, b, m) => { const x = pct(CWLp.shortfall(s.price, a, b, s.ethIs ? 1 / m : m)); return `<dd>${L(`${x} less`, `少 ${x}`)}</dd>`; };
  // For meme and other tokens the rows follow the token's own price: m is how many times it is worth today's, in ETH.
  const lossRows = (s, a, b) => s.wild ? [0.1, 0.5, 2, 10].map((m) => { const k = nm(s.pool.token); return `<dt>${m < 1 ? L(`${k} falls ${pct(100 * (1 - m))} against ETH`, `${k} 相对 ETH 下跌 ${pct(100 * (1 - m))}`) : L(`${k} rises to ${m} times today's price`, `${k} 涨到现价的 ${m} 倍`)}</dt>${less(s, a, b, 1 / m)}`; }).join("") : [0.5, 0.8, 1.25, 2].map((m) => `<dt>${m < 1 ? L(`ETH falls ${pct(100 * (1 - m))} against ${s.pool.token}`, `ETH 相对 ${s.pool.token} 下跌 ${pct(100 * (1 - m))}`) : L(`ETH rises ${pct(100 * (m - 1))} against ${s.pool.token}`, `ETH 相对 ${s.pool.token} 上涨 ${pct(100 * (m - 1))}`)}</dt>${less(s, a, b, m)}`).join("");
  const rangeText = (lower, upper, s) => { if (upper >= 880000) return L("every price", "所有价格"); const p = [lower, upper].map((t) => priceOf(CWLp.sqrtAt(t), s)).sort((x, y) => x - y); return `${num(p[0], p[0] < 1 ? 4 : 2)} – ${num(p[1], p[1] < 1 ? 4 : 2)} ${nm(s.pool.token)}`; };
  const manager = () => { const n = net(); return `<p class="small" style="margin-top:12px">${L("Uniswap's position manager", "Uniswap 头寸管理合约")}: <a href="${n.scan}/address/${n.lp.manager}" target="_blank" rel="noreferrer" style="overflow-wrap:anywhere">${n.lp.manager}</a></p>`; };
  function open(html, plan) {
    const box = $("#pick"); box.innerHTML = html + `<button class="btn ghost" data-x>${L("Cancel", "取消")}</button>`;
    box.querySelector("[data-x]").onclick = () => box.close(); const ok = box.querySelector("[data-ok]"); if (ok) ok.onclick = () => { box.close(); run(plan); }; if (!box.open) box.showModal();
  }
  const tokenLink = (k) => { const a = ethers.getAddress(info(k).address); return `<a href="${R.chain().scan}/token/${a}" target="_blank" rel="noreferrer" style="overflow-wrap:anywhere">${a}</a>`; };
  function addSheet(plan) {
    const s = plan.state, k = s.pool.token, tok = show(plan.pay[1 - s.ethIs], s.pool.token, dec(s.pool.token));
    open(`<h3>${L("Check this deposit", "核对存入")}</h3>
      <dl class="kv"><dt>${L("You put in at most", "最多存入")}</dt><dd>${both(plan.pay, s, 8)}</dd><dt>${L("Pool", "资金池")}</dt><dd>ETH / ${nm(k)}, ${feePct(s.pool)}</dd><dt>${L("Network", "网络")}</dt><dd>${R.chain().name}</dd><dt>${L("Earns while one ETH costs", "赚取手续费的 ETH 价格范围")}</dt><dd>${rangeText(plan.lower, plan.upper, s)}</dd>
      <dt>${L("Cropwell fee on the deposit", "Cropwell 对存入的收费")}</dt><dd>${L("none", "无")}</dd>${FEE ? `<dt>${L("Cropwell fee on trading fees you collect here", "Cropwell 对在此领取的手续费的收费")}</dt><dd>${pct(FEE / 100)}</dd>` : ""}<dt>${L("Network cost", "网络费用")}</dt><dd>${L("shown in your wallet", "见钱包")}</dd></dl>
      <p class="note">${L("You can end up with less than if you had simply kept the two assets. This is impermanent loss. Before any trading fees:", "最终所得可能少于单纯持有这两种资产，这就是无常损失。不计手续费收入时：")}</p><dl class="kv">${lossRows(s, plan.a, plan.b)}</dl>
      <p class="small" style="margin-top:12px">${L(`If the price moves more than ${pct(plan.slippageBps / 100)} before your deposit goes through, it is called off. ETH and tokens that are not needed stay with you.`, `如果存入完成前价格变动超过 ${pct(plan.slippageBps / 100)}，交易会取消。用不到的 ETH 和代币仍归你所有。`)}</p>${manager()}
      ${s.wild ? `<div class="note"><b>${L(`If ${nm(k)} collapses, you can lose nearly all of this deposit, the ETH included.`, `如果 ${nm(k)} 崩盘，你可能损失几乎全部存入资金，包括其中的 ETH。`)}</b> ${L("As it falls, the pool trades your ETH for more of it. Compare the token's address with a source you trust:", "价格下跌时，资金池会用你的 ETH 换入更多该代币。请将代币地址与可信来源核对：")} ${tokenLink(k)}${R.warnList(plan.signs)}</div><label class="tick"><input type="checkbox" id="p-sure"> ${L("I compared the address, and I can afford to lose this money.", "我已核对地址，并且能够承受损失这笔资金。")}</label>` : ""}
      ${plan.approve ? `<p class="small" style="margin-top:12px">${L(`Your wallet will ask twice: first to let Uniswap use at most ${tok}, then to deposit.`, `钱包会请求两次：先授权 Uniswap 最多使用 ${tok}，然后存入。`)}</p>` : ""}
      <button class="btn" data-ok>${plan.approve ? L("Approve and deposit real funds", "授权并存入真实资金") : L("Deposit real funds", "存入真实资金")}</button>`, plan);
    if (s.wild) { const ok = $("#pick [data-ok]"), sure = $("#p-sure"); ok.disabled = true; sure.onchange = () => { ok.disabled = !sure.checked; }; }
  }
  function outSheet(plan) {
    const s = plan.state, n = R.chain();
    open(`<h3>${plan.part ? L("Check this withdrawal", "核对取出") : L("Collect trading fees", "领取手续费")}</h3>
      <dl class="kv">${plan.part ? `<dt>${L(`From the pool (${plan.part}%)`, `从资金池取出 (${plan.part}%)`)}</dt><dd>${both(plan.out, s)}</dd>` : ""}<dt>${L("Trading fees earned", "已赚取的手续费")}</dt><dd>${both(plan.fees, s)}</dd>${FEE ? `<dt>${L(`Cropwell fee, ${pct(FEE / 100)} of those trading fees`, `Cropwell 费用，为上述手续费的 ${pct(FEE / 100)}`)}</dt><dd>${both(plan.cut, s)}</dd>` : ""}
      <dt>${L("You receive about", "约可收到")}</dt><dd>${both(plan.get, s)}</dd><dt>${L("You receive at least", "最少收到")}</dt><dd>${both(plan.sure, s)}</dd><dt>${L("Network", "网络")}</dt><dd>${n.name}</dd><dt>${L("Network cost", "网络费用")}</dt><dd>${L("shown in your wallet", "见钱包")}</dd></dl>
      ${FEE ? `<p class="small" style="margin-top:12px">${L("The Cropwell fee is taken from the trading fees only, never from your deposit. It goes to", "Cropwell 费用仅从手续费收入中扣除，绝不动用你的本金。收款地址")} <a href="${n.scan}/address/${CWMainnet.fee.recipient}" target="_blank" rel="noreferrer" style="overflow-wrap:anywhere">${CWMainnet.fee.recipient}</a>. ${L("Uniswap's own site can also collect and withdraw this position, without this fee.", "你也可以在 Uniswap 官方网站领取和取出此头寸，不需支付此费用。")}</p>` : ""}${manager()}
      <button class="btn" data-ok>${plan.part ? L("Withdraw", "取出") : L("Collect", "领取")}</button>`, plan);
  }
  function choosePart(x) {
    open(`<h3>${L("How much do you want to withdraw?", "想取出多少？")}</h3><p style="margin-top:10px">${L("The fees you have earned are paid out at the same time.", "已赚取的手续费会同时付给你。")}</p>${[25, 50, 100].map((n) => `<button class="btn" data-part="${n}">${n === 100 ? L("Everything", "全部") : n + "%"}</button>`).join("")}`);
    $("#pick").querySelectorAll("[data-part]").forEach((b) => { b.onclick = () => { $("#pick").close(); out(x, Number(b.dataset.part)); }; });
  }
  const out = (x, part) => review(() => CWLp.planRemove({ ...at(), id: x.id, part, slippageBps: slip(x.state.pool), feeBps: FEE }), outSheet, x.state.pool);
  const add = () => { const side = P.side, a = amount(); if (a) review(async () => {
    const p = pool(), x = wild(p) ? await scan(p.token) : null, stop = x && blocked(x, p.token); if (stop) throw new Error(stop);
    const plan = await CWLp.planAdd({ ...at(), pool: p, factor: P.factor, side, amount: a, slippageBps: slip(p) }), s = plan.state; plan.signs = x ? R.signsOf(info(p.token), x) : [];
    if (plan.pay[s.ethIs] > S.bal.ETH || plan.pay[1 - s.ethIs] > S.bal[s.pool.token]) throw new Error(L("That is more than your balance.", "超过你的余额。")); return plan;
  }, addSheet); };
  async function run(plan) {
    if (S.busy) return;
    S.busy = true; S.note = ""; paint();
    try {
      const who = S.me, s = plan.state; await R.attach(); if (S.me !== who) throw new Error(L("The wallet account changed. Start again.", "钱包账户已更改，请重新开始。"));
      const cap = show(plan.approve ? plan.pay[1 - s.ethIs] : 0n, s.pool.token); if (plan.approve) await R.track(L(`Allow ${cap}`, `授权 ${cap}`), () => CWLp.approve({ ...at(), plan }));
      // Right after an approval, the wallet's network node can lag a few seconds behind.
      let tx; for (let i = 0; !tx; i++) try { tx = await dry(plan); } catch (e) { if (!plan.approve || !e.dry || i > 3) throw e; await new Promise((r) => setTimeout(r, 1500)); }
      const label = plan.kind === "add" ? L(`Add ETH and ${nm(s.pool.token)}`, `存入 ETH 和 ${nm(s.pool.token)}`) : plan.kind === "remove" ? L(`Withdraw ${plan.part}%`, `取出 ${plan.part}%`) : L("Collect trading fees", "领取手续费");
      await R.track(label, () => S.signer.sendTransaction(tx)); if (plan.kind === "add") P.text = "";
    } catch (e) { S.note = explain(e, plan.state.pool); }
    S.busy = false;
    try { await balances(); await load(); } catch { /* the old figures stay on screen; the list shows the outcome */ }
    R.draw();
  }

  /* ---------- screen ---------- */
  function list() {
    const el = $("#p-list"); if (!el) return;
    el.innerHTML = !S.me ? `<p>${L("Connect a wallet to see your positions.", "连接钱包后可查看你的头寸。")}</p>` : !P.list ? `<p>${L("Reading the network.", "正在读取网络。")}</p>` : (P.list.length ? P.list.map((x, i) => `<div data-pos style="border-top:1px solid var(--line);margin-top:14px;padding-top:14px"><b>ETH / ${nm(x.state.pool.token)}, ${feePct(x.state.pool)}</b> <span class="small">#${x.id}</span>
      <dl class="kv" style="margin-top:10px"><dt>${L("In the pool now", "目前在池中")}</dt><dd data-in>${both(x.amounts, x.state)}</dd><dt>${L("Fees waiting for you", "待领取的手续费")}</dt><dd data-fees>${both(x.fees, x.state)}</dd><dt>${L("Earns while one ETH costs", "赚取手续费的 ETH 价格范围")}</dt><dd>${rangeText(x.lower, x.upper, x.state)}</dd></dl>
      ${x.liquidity && !x.active ? `<p class="note">${L("The price has left this range, so the position earns no fees right now.", "价格已超出该范围，此头寸目前不赚取手续费。")}</p>` : ""}
      <div class="acts"><button class="btn ghost" type="button" data-c="${i}">${L("Collect fees", "领取手续费")}</button><button class="btn ghost" type="button" data-r="${i}">${L("Withdraw", "取出")}</button></div></div>`).join("") : `<p>${L("You have no positions in these pools.", "你在这些资金池中没有头寸。")}</p>`)
      + (S.me && P.other ? `<p class="small" style="margin-top:12px">${L(`${P.other} more of your ETH positions use tokens that are not on this list. To manage one, paste its token's address above.`, `你还有 ${P.other} 个 ETH 头寸使用未列出的代币。要管理它们，请在上方粘贴代币地址。`)}</p>` : "") + (S.me && P.failed ? `<p class="note">${L(`${P.failed} of your positions could not be read. The token may be blocking transfers. Try Uniswap's own site.`, `有 ${P.failed} 个头寸无法读取，代币可能禁止了转账。请尝试 Uniswap 官方网站。`)}</p>` : "") + (P.more ? `<p class="small" style="margin-top:12px">${L("Only the newest 30 are checked here. Uniswap's own site shows all of them.", "此处仅检查最新的 30 个头寸，Uniswap 官方网站可查看全部。")}</p>` : "");
    el.querySelectorAll("[data-c]").forEach((b) => { b.onclick = () => out(P.list[b.dataset.c], 0); }); el.querySelectorAll("[data-r]").forEach((b) => { b.onclick = () => choosePart(P.list[b.dataset.r]); });
    lock();
  }
  const SHORT = 5;
  function table() {
    const body = $("#p-rates"); if (!body) return;
    const usd = (n) => n == null ? (past[S.chain]?.done ? L("not available", "暂无") : "…") : "$" + n.toLocaleString(loc(), { notation: "compact", maximumSignificantDigits: 3 }), worth = (p) => (P.by === "rate" ? aprOf(p) : day(p)?.money) ?? -1;
    const all = lp().pools.map((p, i) => ({ p, i })).filter((x) => !T.isAddress(x.p.token)).sort((a, b) => worth(b.p) - worth(a.p)), H = [L("APR from fees, past 24 hours", "手续费 APR，过去 24 小时"), L("Money in the pool", "池中资金"), L("Traded in 24 hours", "24 小时交易量")];
    body.innerHTML = (P.all ? all : all.slice(0, SHORT)).map(({ p, i }) => `<tr><th scope="row"><b>ETH / ${nm(p.token)}</b><span>${L("fee", "手续费")} ${feePct(p)}${wild(p) ? " · " + L("meme or other token", "迷因币或其他代币") : ""}</span></th><td class="apr" data-h="${H[0]}">${aprText(p)}</td><td data-h="${H[1]}">${usd(day(p)?.money)}</td><td data-h="${H[2]}">${usd(day(p)?.volume)}</td><td class="go"><button class="btn ghost" type="button" data-pool="${i}" aria-label="${L("Choose", "选择")} ETH / ${nm(p.token)}, ${feePct(p)}">${L("Choose", "选择")}</button></td></tr>`).join("");
    body.querySelectorAll("[data-pool]").forEach((b) => { b.onclick = () => { if (S.busy) return; P.pool = Number(b.dataset.pool); P.text = P.pasteNote = ""; S.note = ""; CW.drawPool(); $("#p-form").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" }); $("#p-pool").focus({ preventScroll: true }); }; });
    const more = $("#p-all"); more.hidden = all.length <= SHORT; more.textContent = P.all ? L("Show fewer", "收起") : L(`Show all ${all.length} pools`, `显示全部 ${all.length} 个资金池`); more.setAttribute("aria-expanded", P.all); more.onclick = () => { P.all = !P.all; table(); };
  }
  const lock = () => root.querySelectorAll("select,input,.seg button,#m-wallet,#p-list button,[data-max]").forEach((x) => { x.disabled = S.busy; });
  function paint() {
    if (!$("#p-go")) return;
    const x = split(), s = P.state, over = x && ["eth", "token"].find((k) => limit(k) != null && pays(x, k) > limit(k));
    for (const k of ["eth", "token"]) { const el = $("#p-" + k); $("#p-bal-" + k).textContent = S.bal[sym(k)] == null ? "–" : show(S.bal[sym(k)], sym(k)); if (k !== P.side) el.value = x ? Number(Number(ethers.formatUnits(pays(x, k), dec(sym(k)))).toPrecision(8)).toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: dec(sym(k)) }) : ""; }
    $("#p-info").innerHTML = `<dt>${L("One ETH costs", "1 ETH 的价格")}</dt><dd>${s ? num(priceOf(s.price, s), 6) + " " + nm(s.pool.token) : "–"}</dd><dt>${L("You earn fees while it costs", "赚取手续费的价格范围")}</dt><dd>${s ? rangeText(...CWLp.range(s.tick, s.spacing, P.factor), s) : "–"}</dd>
      <dt>${L("Fee that traders pay in this pool", "该池向交易者收取的手续费")}</dt><dd>${feePct(pool())}</dd><dt>${L("Part of it that Uniswap keeps", "其中 Uniswap 保留的部分")}</dt><dd>${s ? pct(s.uniswapPct) : "–"}</dd><dt>${L("APR from fees, past 24 hours", "手续费 APR，过去 24 小时")}</dt><dd>${aprText(pool())}</dd>${FEE ? `<dt>${L("Cropwell's part of the fees you collect here", "Cropwell 从你在此领取的手续费中收取")}</dt><dd>${pct(FEE / 100)}</dd>` : ""}`;
    $("#p-hint").textContent = S.note || (P.text && !amount() ? L("Enter a number above zero.", "请输入大于零的数字。") : over === "eth" ? L("More ETH than you have, after keeping a little for the network cost.", "扣除少量网络费用后，ETH 不足。") : over ? L(`You need more ${nm(sym("token"))} for this.`, `${nm(sym("token"))} 不足。`) : "");
    const go = $("#p-go"); go.textContent = !S.me ? L("Connect wallet", "连接钱包") : S.busy ? L("Working…", "处理中…") : L("Review deposit", "核对存入"); go.disabled = S.busy || (!!S.me && (!x || !!over));
    lock();
  }
  /* ---------- pasted tokens ---------- */
  async function paste(text) {
    const id = S.chain, say = (m) => { P.pasteNote = m; if (location.hash === "#pool") CW.drawPool(); }; let a; P.paste = text;
    try { a = ethers.getAddress(text.trim()).toLowerCase(); } catch { return say(L("That is not a contract address. It starts with 0x and has 42 characters.", "这不是合约地址。合约地址以 0x 开头，共 42 个字符。")); }
    const pick = () => { const i = lp().pools.findIndex((p) => info(p.token).address.toLowerCase() === a); if (i < 0) return false; Object.assign(P, { pool: i, text: "", paste: "" }); S.note = ""; say(""); return true; };
    if (pick()) return;
    if (!S.me) return say(L("Connect your wallet first. The token's pools are read through it.", "请先连接钱包，需要通过钱包读取该代币的资金池。"));
    say(L("Looking for the token's pools…", "正在查找该代币的资金池…"));
    let x, pools; try { [x, pools] = await Promise.all([R.lookUp(a), CWLp.find({ ...at(), address: a })]); } catch { x = { error: "upstream" }; }
    if (id !== S.chain) return;
    if (x.error) return say(x.error === "not_token" ? L(`There is no token at this address on ${R.chain().name}. Check the network.`, `${R.chain().name} 上该地址没有代币，请检查网络。`) : L("The token could not be read. Try again shortly.", "无法读取该代币，请稍后重试。"));
    if (!pools.length) return say(L("Uniswap v3 has no pool of ETH and this token that holds at least 1 ETH. Pools on Uniswap v2, v4 and other exchanges do not work here.", "Uniswap v3 上没有该代币与 ETH 的、至少持有 1 ETH 的资金池。Uniswap v2、v4 及其他交易所的资金池在此不可用。"));
    own().push({ address: a, dec: x.decimals, sym: T.clean(x.symbol, 16), name: T.clean(x.name, 40), pools }); scans[id + a] = Promise.resolve(x); if (own().length > 20) own().shift(); keep(); seen = ""; pick();
  }
  // Leaves the user's position alone; it only takes the token off this browser's list.
  function forget(k) { mine[S.chain] = own().filter((t) => t.address !== k); keep(); P.pool = 0; P.text = ""; P.list = null; seen = ""; CW.drawPool(); }
  async function about() {
    const p = pool(), el = $("#p-signs"); if (!el) return; const x = await scan(p.token); if (p.address !== pool().address || !$("#p-signs")) return;
    const stop = blocked(x, p.token), list = R.signsOf(info(p.token), x); $("#p-signs").innerHTML = (stop ? `<p><b>${stop}</b></p>` : "") + (R.warnList(list) || `<p>${L("GoPlus' public scan reports no known warning signs. That does not make it safe.", "GoPlus 公开扫描未发现已知风险迹象，但这并不代表安全。")}</p>`);
  }
  CW.drawPool = () => {
    const n = net(), link = (a, t) => `<a href="${n.scan}/address/${a}" target="_blank" rel="noreferrer">${t}</a>`, field = (k) => `<div class="f"><header><label for="p-${k}">${nm(sym(k))}</label><span>${L("Balance", "余额")} <span id="p-bal-${k}">–</span></span></header><div><input id="p-${k}" inputmode="decimal" autocomplete="off" placeholder="0.0" value="${k === P.side ? esc(P.text) : ""}"><button type="button" data-max="${k}">${L("Max", "最大")}</button><b>${T.isAddress(sym(k)) ? info(sym(k)).sym || "?" : sym(k)}</b></div></div>`;
    if (!lp().pools[P.pool]) P.pool = 0;
    const p = pool(), odd = wild(p), group = (label, f) => { const o = lp().pools.map((q, i) => f(q) ? `<option value="${i}"${i === P.pool ? " selected" : ""}>ETH / ${nm(q.token)}, ${L("fee", "手续费")} ${feePct(q)}</option>` : "").join(""); return o && `<optgroup label="${label}">${o}</optgroup>`; };
    root.innerHTML = `<div class="bar"><h1 class="h2">${L("Liquidity on mainnet", "主网流动性")}</h1><div class="ctl"><label class="sr" for="m-net">${L("Network", "网络")}</label><select id="m-net">${Object.entries(CWMainnet.chains).filter(([, c]) => c.lp).reverse().map(([k, c]) => `<option value="${k}"${k === S.chain ? " selected" : ""}>${c.name}</option>`).join("")}</select><button class="btn" id="m-wallet" type="button">${S.me ? short(S.me) : L("Connect wallet", "连接钱包")}</button></div></div>
      <p class="note" style="margin:0 0 18px;max-width:none">${L("This page uses real money, and you can lose it. The fees you earn may not make up for a loss when prices move.", "此页面使用真实资金，你可能会亏损。价格变动造成的损失，手续费收入未必能弥补。")}</p>
      <section class="panel rates"><div class="bar" style="margin:0"><h2>${L("What the pools paid", "资金池的历史手续费")}</h2><div class="ctl"><label class="sr" for="p-by">${L("Order", "排序")}</label><select id="p-by">${[["size", L("Largest pools first", "资金最多的在前")], ["rate", L("Highest past APR first", "历史 APR 最高的在前")]].map(([k, t]) => `<option value="${k}"${k === P.by ? " selected" : ""}>${t}</option>`).join("")}</select></div></div>
        <p class="small" style="margin-top:8px">${L("These are past fees, not a forecast. The APR takes one day of trading fees and stretches it over a year, so it can be very different tomorrow. It does not count losses when prices move, which can be larger than the fees.", "这是过去的手续费，并非预测。APR 由一天的手续费推算为全年，明天可能大不相同。它不包含价格变动造成的损失，而该损失可能超过手续费。")}</p>
        <table><thead><tr><th scope="col">${L("Pool", "资金池")}</th><th scope="col" class="apr">${L("APR from fees, past 24 hours", "手续费 APR，过去 24 小时")}</th><th scope="col">${L("Money in the pool", "池中资金")}</th><th scope="col">${L("Traded in 24 hours", "24 小时交易量")}</th><td></td></tr></thead><tbody id="p-rates"></tbody></table>
        <button type="button" class="plain" id="p-all" hidden></button>
        <p class="small">${L(`Average over everyone in the pool, after Uniswap's part and Cropwell's ${pct(FEE / 100)} of the fees. What you earn also depends on the price range you choose. Trading data: DEX Screener.`, `为池中所有人的平均值，已扣除 Uniswap 的部分和 Cropwell 收取的 ${pct(FEE / 100)} 手续费分成。实际收入还取决于你选择的价格范围。交易数据：DEX Screener。`)}</p></section>
      <div class="cols"><div><section class="panel" id="p-form"><h2>${L("Add liquidity", "添加流动性")}</h2><p class="small">${L("Put ETH and another token into a Uniswap pool. Traders use them and pay you part of the pool's fee. The position belongs to your wallet, and you can take it out at any time.", "把 ETH 和另一种代币放入 Uniswap 资金池，供交易者使用，你会获得池中手续费的一部分。头寸归你的钱包所有，可随时取出。")}</p>
        <div class="f"><header><label for="p-pool">${L("Pool", "资金池")}</label></header><div><select id="p-pool" style="flex:1;margin:0">${group(L("Main assets", "主要资产"), (q) => !wild(q))}${group(L("Meme and other tokens", "迷因币及其他代币"), (q) => wild(q) && !T.isAddress(q.token))}${group(L("Added by you", "你添加的代币"), (q) => T.isAddress(q.token))}</select></div></div>
        <div class="paste"><label for="p-paste">${L("Another token? Paste its contract address", "其他代币？粘贴其合约地址")}</label><div><input id="p-paste" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="0x…" value="${esc(P.paste)}"><button class="btn ghost" type="button" id="p-add">${L("Use", "使用")}</button></div>${P.pasteNote ? `<p class="hint" role="status">${esc(P.pasteNote)}</p>` : ""}</div>
        ${odd ? `<div class="note" id="p-about"><b>${esc(info(p.token).name || nm(p.token))}</b><br>${T.isAddress(p.token) ? L("Cropwell has not checked this token, and anyone can create one with any name. Compare the whole address:", "Cropwell 未核查此代币，任何人都可以用任意名称创建代币。请核对完整地址：") : L("Listed because its pool is large, not as a recommendation. It can lose nearly all its value within hours. Address:", "列出是因为其资金池较大，并非推荐。它可能在数小时内失去几乎全部价值。地址：")} ${tokenLink(p.token)}<div id="p-signs"><p>${L("Checking for warning signs…", "正在检查风险迹象…")}</p></div>${T.isAddress(p.token) ? `<button type="button" class="plain" id="p-forget">${L("Remove from my list", "从我的列表中移除")}</button>` : ""}</div>` : ""}
        <div class="seg"><span>${L("Earn fees at", "赚取手续费的价格")}</span>${FACTORS.map((f) => `<button type="button" data-pf="${f}" aria-pressed="${f === P.factor}">${f === 2 ? L("Half to double today's", "现价的一半到两倍") : f ? L("About 20% around today's", "现价上下约 20%") : L("Every price", "所有价格")}</button>`).join("")}</div>
        <p class="small" style="margin-top:8px">${P.factor ? L("A narrower range earns more fees per dollar while the price stays inside, loses more when the price moves, and stops earning outside it.", "范围越窄，价格在范围内时每单位资金赚取的手续费越多，但价格变动时损失也越大，超出范围后停止赚取。") : L("The simplest choice: it never stops earning, but earns less per dollar.", "最简单的选择：不会停止赚取，但每单位资金的收入较少。")}</p>
        ${field("eth")}${field("token")}
        <dl class="kv" id="p-info"></dl><p class="hint" id="p-hint" role="status"></p><div class="acts"><button class="btn big" id="p-go" type="button"></button></div>
        <p class="small" style="margin-top:14px">${L("You need both assets, worth about the same.", "你需要同时持有两种资产，价值大致相等。")} <a href="#mainnet" id="p-swap">${L("Swap for the other half first", "先兑换另一半")}</a>. ${L("The APR above is from the past. We show no expected return, because it depends on future trading and prices.", "上方 APR 为历史数据。我们不显示预期收益，因为它取决于未来的交易量和价格。")}</p></section>
        <section class="panel"><h2>${L("Your positions", "你的头寸")}</h2><div id="p-list"></div></section></div>
      <aside><section class="panel"><h3>${L("How you can lose money", "可能亏损的情况")}</h3><ul class="risk">${[
        L("Impermanent loss: when ETH moves against the other token, the pool leaves you with more of the one that got cheaper. If ETH doubles or halves, an every-price position is worth about 5.7% less than simply holding, before fees. Narrower ranges lose more.", "无常损失：当 ETH 相对另一种代币涨跌时，池中留给你的更多是变便宜的那一种。如果 ETH 翻倍或腰斩，全价格范围头寸的价值比单纯持有少约 5.7%（不计手续费）。范围越窄，损失越大。"),
        L("The assets themselves can fall in price.", "资产本身的价格也可能下跌。"), L("Fees depend on how much others trade. They can be close to zero.", "手续费收入取决于他人的交易量，可能接近于零。"),
        ...(odd ? [L(`If ${nm(p.token)} falls, the pool trades your ETH for more of it. If it goes to zero, an every-price position goes to zero too.`, `如果 ${nm(p.token)} 下跌，资金池会用你的 ETH 换入更多该代币。如果它归零，全价格范围的头寸也会归零。`), L("A token's creator or a large holder can sell at any moment, and some tokens are built to trap buyers.", "代币的创建者或大户可能随时抛售，有些代币专为困住买家而设计。")] : []),
        odd ? "" : S.chain === "4663" ? L("Paxos can freeze USDG.", "Paxos 可以冻结 USDG。") : L("Circle can freeze USDC. cbBTC depends on Coinbase holding the Bitcoin behind it.", "Circle 可以冻结 USDC。cbBTC 依赖 Coinbase 保管其背后的比特币。"),
        L("Uniswap v3's contracts were audited, but Cropwell's page was not. An audit lowers the risk of a bug and does not remove it.", "Uniswap v3 的合约经过审计，但 Cropwell 的页面没有。审计可以降低漏洞风险，但不能消除。"),
      ].filter(Boolean).map((t) => `<li>${t}</li>`).join("")}</ul></section>
      <section class="panel"><h3>${L("Contracts", "合约")}</h3><dl class="kv"><dt>${L("Position manager", "头寸管理合约")}</dt><dd>${link(n.lp.manager, short(n.lp.manager))}</dd><dt>ETH / ${nm(p.token)}, ${feePct(p)}</dt><dd>${link(p.address, short(p.address))}</dd></dl><p class="small" style="margin-top:14px">${L("Both are Uniswap's, not Cropwell's. Cropwell is not connected with Uniswap.", "以上均为 Uniswap 的合约，不属于 Cropwell。Cropwell 与 Uniswap 没有关联。")}</p></section>
      <section class="panel"><h3>${L("Transactions", "交易状态")}</h3><div id="m-log"></div></section></aside></div>`;
    $("#m-net").onchange = (e) => { P.text = P.paste = P.pasteNote = ""; P.pool = 0; P.list = null; R.use(e.target.value); }; $("#m-wallet").onclick = R.choose;
    $("#p-by").onchange = (e) => { P.by = e.target.value; table(); };
    $("#p-pool").onchange = (e) => { P.pool = Number(e.target.value); P.text = P.pasteNote = ""; S.note = ""; CW.drawPool(); };
    $("#p-add").onclick = () => paste($("#p-paste").value); $("#p-paste").onkeydown = (e) => { if (e.key === "Enter") paste(e.target.value); }; $("#p-paste").oninput = (e) => { P.paste = e.target.value; }; if ($("#p-forget")) $("#p-forget").onclick = () => forget(p.token);
    // The swap page opens with this token chosen.
    if (odd) $("#p-swap").onclick = (e) => { e.preventDefault(); if (S.busy) return; location.hash = "#mainnet"; R.swapFor(info(p.token).address); };
    for (const k of ["eth", "token"]) $("#p-" + k).oninput = (e) => { P.side = k; P.text = e.target.value; S.note = ""; paint(); };
    root.querySelectorAll("[data-max]").forEach((b) => { b.onclick = () => { const k = b.dataset.max, m = limit(k); if (m == null) return; P.side = k; P.text = ethers.formatUnits(m, dec(sym(k))); $("#p-" + k).value = P.text; S.note = ""; paint(); }; });
    root.querySelectorAll("[data-pf]").forEach((b) => { b.onclick = () => { P.factor = Number(b.dataset.pf); S.note = ""; CW.drawPool(); }; });
    $("#p-go").onclick = () => S.me ? add() : R.choose();
    R.log(); sync(); list(); paint(); about(); rates();
  };
}
