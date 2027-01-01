/* global ethers, CWMainnet, CWLaunch */
// Launch page: a form that creates a token through Clanker v5 from the user's own wallet, and one page per token.
// This page does not list, rank or promote launched tokens.
{
  const CW = window.CW, { L } = CW, R = CW.real, { S, esc, short } = R, C = CWMainnet, $ = (s) => document.querySelector(s), root = $("#mainnet");
  const F = { open: null, why: "", net: "", pair: "", name: "", symbol: "", text: "", x: "", picture: "", creator: C.launch.creatorRate.min, burn: 0, others: [], calm: true, first: "", ok: false, seen: "", token: null, owed: null, owedOf: "" }, loc = () => CW.lang === "zh" ? "zh-CN" : "en-US";
  const pct = (n) => n.toLocaleString(loc(), { maximumFractionDigits: 3 }) + "%", P = CWLaunch.percent, chosen = () => CWLaunch.split(CWLaunch.terms(C.launch, F.creator, F.burn));
  const NONE = { text: "", x: "", picture: "" }, about = () => ({ text: F.text.trim(), x: F.x.trim().replace(/^@/, ""), picture: F.picture }), face = (picture, symbol) => picture ? `<img class="face" src="${picture}" alt="">` : `<span class="face" aria-hidden="true">${esc((symbol || "?").slice(0, 1))}</span>`;
  // The launch page has its own list of networks, so it sets the wallet's network the way the bridge does (R.over).
  const net = () => C.launchNet(F.net), here = () => String(S.over?.id ?? S.chain), pairOf = (n) => n.pairs.find((p) => p.sym === F.pair) || n.pairs[0];
  const amt = (x, p) => Number(ethers.formatUnits(x, p.dec)).toLocaleString(loc(), { maximumSignificantDigits: 4 }) + " " + p.sym, num = (x) => Number(ethers.formatUnits(x, 18)).toLocaleString(loc(), { maximumFractionDigits: 0 });
  const at = (n = net()) => ({ ethers, config: C, chain: n, runner: S.signer, me: S.me }), draw = () => R.draw();
  const link = (n, a, t) => `<a href="${n.scan}/address/${a}" target="_blank" rel="noreferrer" style="overflow-wrap:anywhere">${t || a}</a>`;

  const WHY = () => ({
    name: L("Use 2 to 32 plain letters, numbers and spaces for the name.", "名称请使用 2 至 32 个英文字母、数字或空格。"),
    symbol: L("Use 2 to 10 capital letters or numbers for the symbol.", "符号请使用 2 至 10 个大写字母或数字。"),
    copy: L("This looks like the name of an existing coin, company or person. Choose another one.", "该名称与已有的代币、公司或人物相似，请更换。"),
    text: L("Use at most 280 characters for the description, without links.", "简介最多 280 个字符，且不能包含链接。"),
    x: L("The X account uses only letters, numbers and underscores, 15 at most.", "X 账号只能包含字母、数字和下划线，最多 15 个字符。"),
    picture: L("This picture cannot be used. Try a JPG or PNG.", "无法使用该图片，请尝试 JPG 或 PNG。"),
    wallet: L("Enter a full wallet address for each person you share with, each one only once and not your own.", "请为每位分享者输入完整的钱包地址，不能重复，也不能是你自己的地址。"),
    shares: L("Use whole percentages from 1, adding up to at most 99.", "请使用 1 以上的整数百分比，总和最多为 99。"),
    first: L("The first buy cannot be made like this. Try another amount, or leave it empty.", "无法按此进行首次买入。请尝试其他数量，或留空。"),
    funds: L("Your balance does not cover the first buy and the network cost.", "余额不足以支付首次买入和网络费用。"),
    pair: L("Clanker does not accept this pair right now. Choose another one.", "Clanker 目前不接受该交易对，请更换。"),
    paused: L("Clanker is not accepting launches on this network right now.", "Clanker 目前在该网络上暂停发行。"),
    "fees changed": L("Clanker changed its fees, so launches are stopped here until the page is updated.", "Clanker 更改了费用。在本页更新之前，此处暂停发行。"),
  });
  const CLOSED = () => L("Launches are not open yet. Nothing was sent.", "发行尚未开放。未发送任何内容。");
  // The one switch is launch.send in mainnet-config.js, and launch.sendOn lists the networks it covers. In a preview, only the owner's own wallet can send.
  const canSend = () => C.launch.send === true && C.launch.sendOn.includes(here()) && (!C.launch.preview || S.me?.toLowerCase() === C.fee.recipient.toLowerCase());
  const shut = () => C.launch.send !== true ? L("Launches are not open yet", "发行尚未开放") : !C.launch.sendOn.includes(here()) ? L("Not open on this network yet", "该网络尚未开放") : !canSend() ? L("Only the project owner can send in this preview", "预览版仅限项目方发送") : "";
  // Every transaction of this page goes through here, so the switch is checked right before the wallet is asked.
  const send = async (tx) => { if (!canSend()) throw Object.assign(new Error("closed"), { closed: true }); return S.signer.sendTransaction(tx); };
  const explain = (e) => {
    if (e?.code === "UNSAFE_LAUNCH") return WHY()[e.why] || L("Stopped: Clanker's contracts do not look as expected.", "已停止：Clanker 的合约与预期不符。");
    if (e?.closed) return CLOSED();
    if (e?.dry) return L("The network says this launch would fail, or it took too long to confirm. Start again. Nothing was sent.", "网络提示该发行会失败，或确认时间过长。请重新开始。未发送任何交易。");
    return R.explain(e);
  };

  /* ---------- launching ---------- */
  async function gate() {
    try { const x = await (await fetch("/api/launch", { cache: "no-store" })).json(); F.open = Array.isArray(x.open) ? x.open.filter((id) => C.launch.open.includes(id) && C.launchNet(id)) : []; F.why = x.why || ""; } catch { F.open = []; F.why = ""; }
    draw();
  }
  const canBuy = (n) => !!(n.launch.adapter && pairOf(n).native);
  // What the creator spends on the first buy. 0n when there is none, null when it is not a number.
  const spend = () => { const t = F.first.trim().replace(",", "."); if (!t || !canBuy(net())) return 0n; try { return /^\d*\.?\d*$/.test(t) && /\d/.test(t) && !(ethers.parseEther(t) % 10n ** BigInt(18 - net().pairs[0].dec)) ? ethers.parseEther(t) : null; } catch { return null; } };
  const wrong = () => (F.name && F.symbol ? CWLaunch.checkName(F.name.trim(), F.symbol.trim()) : null) || CWLaunch.checkAbout(about()) || (S.me && F.others.every((o) => o.address && o.pct) ? CWLaunch.checkShares({ ethers, me: S.me, others: F.others }) : null) || (spend() === null ? "first" : null) || (S.me && spend() && S.bal[net().coin] != null && spend() >= S.bal[net().coin] ? "funds" : null), ready = () => F.name && F.symbol && F.others.every((o) => o.address && o.pct) && !wrong() && F.ok;
  // Redrawn small in the browser: this drops hidden data such as the place a photo was taken, and keeps it cheap to store in the token.
  async function shrink(file) {
    const b = await createImageBitmap(file), side = Math.min(b.width, b.height), c = document.createElement("canvas"), g = c.getContext("2d");
    for (const size of [128, 96, 64]) { c.width = c.height = size; g.fillStyle = "#fff"; g.fillRect(0, 0, size, size); g.drawImage(b, (b.width - side) / 2, (b.height - side) / 2, side, side, 0, 0, size, size); for (const q of [0.8, 0.6, 0.4]) { const out = c.toDataURL("image/jpeg", q); if (out.length < 5000) return out; } }
    throw new Error("too big");
  }
  async function dry(plan) { try { return await CWLaunch.prepare({ ...at(), plan }); } catch (e) { throw e.code === "UNSAFE_LAUNCH" || e.code === "INSUFFICIENT_FUNDS" ? e : Object.assign(new Error("dry"), { dry: true }); } }
  async function review() {
    if (S.busy || !ready()) return;
    S.busy = true; S.note = ""; paint();
    try {
      await R.attach();
      const now = (await S.signer.provider.getBlock("latest")).timestamp, plan = await CWLaunch.plan({ ...at(), name: F.name.trim(), symbol: F.symbol.trim(), about: about(), creator: F.creator, burn: F.burn, now, pair: pairOf(net()), others: F.others.map((o) => ({ ...o })), calm: F.calm, first: spend() }), tx = await dry(plan), gas = (await S.signer.provider.getFeeData()).gasPrice;
      S.busy = false; paint(); sheet(plan, gas ? gas * tx.gasLimit * 10n / 12n : null);
    } catch (e) { S.busy = false; S.note = explain(e); paint(); }
  }
  const share = (part, all) => all ? Number(part * 1000000n / all) / 10000 : 0;
  const taxRows = (rates) => `<dt>${L("Tax on every buy and every sell", "每次买入和卖出的税")}</dt><dd>${pct(P(rates.tax))}</dd><dt>${L("Your part of each trade", "每笔交易归你")}</dt><dd>${pct(P(rates.creator))}</dd><dt>${L("Clanker's part of each trade", "每笔交易归 Clanker")}</dt><dd>${pct(P(rates.clanker))}</dd><dt>${L("The Cropwell project owner's part of each trade", "每笔交易归 Cropwell 项目方")}</dt><dd>${pct(P(rates.project))}</dd>${rates.burn ? `<dt>${L("Burned from each trade", "每笔交易销毁")}</dt><dd>${pct(P(rates.burn))}</dd>` : ""}`;
  function sheet(plan, cost) {
    const box = $("#pick"), n = net(), own = n.own, b = plan.buy, p = plan.params, a = CWLaunch.unpack(p.metadataValues[0], p.metadataValues[1]);
    box.innerHTML = `<h3>${L("Check this launch", "核对发行")}</h3>${a.picture ? `<p>${face(a.picture)}</p>` : ""}
      <dl class="kv"><dt>${L("Name", "名称")}</dt><dd>${esc(p.tokenName)}</dd><dt>${L("Symbol", "符号")}</dt><dd>${esc(p.tokenSymbol)}</dd><dt>${L("Network", "网络")}</dt><dd>${n.name}</dd><dt>${L("Traded against", "交易对")}</dt><dd>${plan.pair.sym}</dd><dt>${L("Supply, all of it in the trading pool", "总量，全部进入交易池")}</dt><dd>${num(plan.supply)}</dd>
      ${b ? `<dt>${L("Your first buy", "你的首次买入")}</dt><dd>${amt(b.amountIn, own)}</dd><dt>${L("You receive about", "你大约获得")}</dt><dd id="l-got">${num(plan.got)} (${pct(share(plan.got, plan.supply))})</dd><dt>${L("At least, or the launch fails", "至少（否则发行失败）")}</dt><dd>${num(b.minAmountOut)}</dd>` : `<dt>${L("Tokens you receive", "你获得的代币")}</dt><dd>${L("none", "无")}</dd>`}
      ${a.text ? `<dt>${L("Description", "简介")}</dt><dd>${esc(a.text)}</dd>` : ""}${a.x ? `<dt>X</dt><dd>@${esc(a.x)}</dd>` : ""}${taxRows(plan.rates)}${p.feeSlots.length ? `<dt>${L("Your part is shared", "你的部分分配如下")}</dt><dd>${p.feeSlots.map((s) => `${s.isCreator ? L("you", "你") : `<span style="overflow-wrap:anywhere">${s.recipient}</span>`} ${s.relativeWeightBps / 100}%`).join("<br>")}</dd>` : ""}<dt>${L("Protection against bots", "防机器人保护")}</dt><dd>${p.antiSnipeEnabled ? L("on, 20 seconds", "开启，20 秒") : L("off", "关闭")}</dd><dt>${L("Clanker launch fee", "Clanker 发行费")}</dt><dd>${plan.fee ? amt(plan.fee, own) : L("none", "无")}</dd><dt>${L("Network cost, estimated", "网络费用（估算）")}</dt><dd>${cost == null ? L("shown in your wallet", "见钱包") : amt(cost, own)}</dd></dl>
      <p class="small" style="margin-top:12px">${L("Token address", "代币地址")}: <b style="overflow-wrap:anywhere">${plan.token}</b><br>${L("Cropwell's part goes to", "Cropwell 部分的收款地址")} ${link(n, C.fee.recipient)}</p>
      <p class="note">${L("This cannot be undone. The name, symbol, picture, description, pair, tax and split can never be changed, and the token can never be deleted. Clanker sets the opening price and can move it until your launch is confirmed.", "此操作不可撤销。名称、符号、图片、简介、交易对、税率和分配永远无法更改，代币也无法删除。开盘价由 Clanker 设定，在你的发行确认之前可能变动。")}</p>
      <button class="btn" data-ok${canSend() ? "" : " disabled"}>${shut() || L("Launch with real funds", "使用真实资金发行")}</button><button class="btn ghost" data-x>${L("Cancel", "取消")}</button>`;
    box.querySelector("[data-x]").onclick = () => box.close(); box.querySelector("[data-ok]").onclick = () => { box.close(); run(plan); }; box.showModal();
  }
  async function run(plan) {
    if (S.busy || !canSend()) return;
    S.busy = true; S.note = ""; paint(); const id = F.net; let done = false;
    try {
      const who = S.me; await R.attach(); if (S.me !== who) throw new Error(L("The wallet account changed. Start again.", "钱包账户已更改，请重新开始。"));
      const tx = await dry(plan);
      await R.track(L(`Launch ${plan.params.tokenSymbol}`, `发行 ${plan.params.tokenSymbol}`), () => send(tx)); done = true;
    } catch (e) { S.note = explain(e); }
    S.busy = false;
    if (done) { F.name = F.symbol = F.text = F.x = F.picture = ""; F.first = ""; F.others = []; F.ok = false; F.owedOf = ""; remember(id, plan); location.hash = `launch/${id}/${plan.token}`; } else draw();
  }

  // Kept on this device only, so creators find their tokens again.
  const mineKey = "cw-launched", launched = () => { try { const l = JSON.parse(localStorage.getItem(mineKey)); return Array.isArray(l) ? l.filter((t) => C.launchNet(t?.id) && ethers.isAddress(t?.a) && typeof t.s === "string") : []; } catch { return []; } };
  const remember = (id, plan) => { try { localStorage.setItem(mineKey, JSON.stringify([{ id, a: plan.token, s: plan.params.tokenSymbol }, ...launched()].slice(0, 20))); } catch { /* storage is off */ } };

  /* ---------- one token ---------- */
  function wanted() {
    const [, id, a] = location.hash.slice(1).split("/"), n = C.launchNet(id || "");
    return n && ethers.isAddress(a) ? { id, n, a: ethers.getAddress(a) } : null;
  }
  // Read again once a wallet is connected: its connection is used instead of the public one.
  const tag = (w) => w.id + w.a + (S.signer && here() === w.id ? S.me : ""), isHidden = (w) => C.launch.hidden.some((x) => x.toLowerCase() === `${w.id}:${w.a}`.toLowerCase());
  async function load(w) {
    const key = tag(w); F.seen = key; F.token = null;
    let t; try { const runner = S.signer && here() === w.id ? S.signer.provider : new ethers.JsonRpcProvider(w.n.rpc, Number(w.id), { staticNetwork: true }); t = await CWLaunch.read({ ethers, config: C, chain: w.n, runner, token: w.a, me: S.signer && here() === w.id ? S.me : null }) || { none: true }; } catch { t = { failed: true }; }
    if (F.seen === key) { F.token = t; draw(); }
  }
  async function claim(n, pair, after) {
    if (S.busy || !canSend()) return;
    S.busy = true; S.note = ""; draw();
    try { await R.attach(); const tx = await CWLaunch.claim({ ...at(n), pair }); await R.track(L(`Collect creator fees in ${pair.sym}`, `领取创建者费用（${pair.sym}）`), () => send(tx)); } catch (e) { S.note = explain(e); }
    S.busy = false; F.owedOf = ""; after?.(); draw();
  }
  // What the connected account can collect on this network, from every token it earns from.
  async function owing() {
    const key = F.net + S.me; if (!S.signer || F.owedOf === key) return; F.owedOf = key; F.owed = null;
    let x; try { x = await CWLaunch.owedTo(at()); } catch { x = "failed"; }
    if (F.owedOf === key) { F.owed = x; paintOwed(); }
  }
  function paintOwed() {
    const box = $("#l-fees"); if (!box) return; const list = Array.isArray(F.owed) ? F.owed.filter((x) => x.owed) : [];
    box.innerHTML = !S.me ? `<p>${L("Connect a wallet to see what you can collect.", "连接钱包后可查看可领取的费用。")}</p>` : F.owed === "failed" ? `<p>${L("The network cannot be reached from this page right now.", "此页面目前无法连接该网络。")}</p>` : !F.owed ? "<progress></progress>" : !list.length ? `<p>${L("Nothing to collect on this network.", "该网络上暂无可领取的费用。")}</p>`
      : list.map((x, i) => `<dl class="kv"><dt>${L("Ready to collect", "可领取")}</dt><dd>${amt(x.owed, x.pair)}</dd></dl><div class="acts"><button class="btn" type="button" data-claim="${i}"${S.busy || !canSend() ? " disabled" : ""}>${L(`Collect ${x.pair.sym}`, `领取 ${x.pair.sym}`)}</button></div>`).join("");
    box.querySelectorAll("[data-claim]").forEach((b) => { b.onclick = () => claim(net(), list[b.dataset.claim].pair); });
  }
  function drawToken(w) {
    if (here() === w.id) R.over(w.n);
    if (F.seen !== tag(w)) load(w);
    const t = F.token, hidden = isHidden(w), good = t && !t.none && !t.failed, mine = good && S.me && here() === w.id && t.earners.some((e) => e.address.toLowerCase() === S.me.toLowerCase()), swap = !!C.chains[w.id];
    const mail = C.launch.report && `mailto:${C.launch.report}?subject=${encodeURIComponent("Report token " + w.id + ":" + w.a)}`;
    const said = !t ? L("Reading the network.", "正在读取网络。") : t.failed ? L("The network cannot be reached from this page right now.", "此页面目前无法连接该网络。") : t.none ? L("This token was not launched through Cropwell, so there is no page for it here.", "该代币并非通过 Cropwell 发行，因此这里没有它的页面。") : L("This token was reported, so its page is hidden here. It still exists on the network. Hiding it does not say who is right.", "该代币已被举报，因此此处隐藏其页面。它仍存在于网络上。隐藏并不代表对举报作出判断。");
    const shown = good && !hidden, a = shown ? t.about : NONE, held = shown && t.supply ? Number(t.held * 1000000n / t.supply) / 10000 : 0;
    root.innerHTML = `<div class="bar">${shown ? face(a.picture, t.symbol) : ""}<h1 class="h2" style="flex:1 1 200px">${shown ? `${esc(t.name.slice(0, 40))} <span class="soft">${esc(t.symbol.slice(0, 12))}</span>` : L("Token page", "代币页面")}</h1><div class="ctl"><button class="btn" id="m-wallet" type="button">${S.me ? short(S.me) : L("Connect wallet", "连接钱包")}</button></div></div>
      <p class="note" style="margin:0 0 18px;max-width:none">${L("Made by a user, not by Cropwell. Nobody at Cropwell checked or approved it. Most new tokens lose all their value, and some are scams.", "由用户创建，并非 Cropwell。Cropwell 未对其进行审查或认可。大多数新代币会失去全部价值，其中一些是骗局。")}</p>
      <div class="cols"><section class="panel">${shown ? `${a.text ? `<h2>${L("In the creator's words", "创建者的介绍")}</h2><p style="overflow-wrap:anywhere">${esc(a.text)}</p>` : ""}${a.x ? `<p style="margin-top:10px"><a href="https://x.com/${esc(a.x)}" target="_blank" rel="noreferrer nofollow ugc">@${esc(a.x)}</a> <span class="small">${L("on X, not checked by Cropwell", "X 账号，Cropwell 未核实")}</span></p>` : ""}
        <h2${a.text || a.x ? ' style="margin-top:26px"' : ""}>${L("Facts from the network", "链上信息")}</h2><dl class="kv"><dt>${L("Network", "网络")}</dt><dd>${w.n.name}</dd><dt>${L("Traded against", "交易对")}</dt><dd>${t.pair ? t.pair.sym : link(w.n, t.quote, short(t.quote))}</dd><dt>${L("Starting liquidity", "初始流动性")}</dt><dd id="l-lock">${L("locked forever", "永久锁定")}</dd><dt>${L("Supply, fixed", "总量（固定）")}</dt><dd>${num(t.supply)}</dd><dt>${L("The creator's wallet holds", "创建者钱包持有")}</dt><dd>${pct(held)}</dd><dt>${L("Launched", "发行时间")}</dt><dd>${new Date(t.launched * 1000).toLocaleString(loc())}</dd><dt>${L("Tax on a buy, fixed", "买入税（固定）")}</dt><dd>${pct(t.buyPct)}</dd><dt>${L("Tax on a sell, fixed", "卖出税（固定）")}</dt><dd>${pct(t.sellPct)}</dd>${t.burned ? `<dt>${L("Burned so far", "已销毁")}</dt><dd id="l-burned">${num(t.burned)} (${pct(share(t.burned, t.supply))})</dd>` : ""}</dl>
        <p class="small" style="margin-top:14px">${L("Of each trade", "每笔交易中")}: ${L("creator", "创建者")} ${pct(P(t.rates.creator))}, ${L("Cropwell project owner", "Cropwell 项目方")} ${pct(P(t.rates.project))}, Clanker ${pct(P(t.rates.clanker))}${t.rates.burn ? L(`, burned ${pct(P(t.rates.burn))}`, `，销毁 ${pct(P(t.rates.burn))}`) : ""}.${t.earners.length > 1 ? ` ${L("The creator's part is shared by", "创建者部分的分配")}: ${t.earners.map((e) => `${link(w.n, e.address, short(e.address))} ${pct(e.pct)}`).join(", ")}.` : ""}</p>
        <p class="small" style="margin-top:14px">${L("Clanker's contract holds the starting liquidity and has no way to take it out. That does not protect the price: holders can still sell, and a creator can buy at launch and hold tokens in other wallets.", "初始流动性由 Clanker 的合约持有，无法取出。但这并不能保证价格：持有者仍可卖出，创建者也可能在发行时买入，并在其他钱包中持有代币。")}</p>
        <p class="small" style="margin-top:14px">${L("Token", "代币")}: ${link(w.n, w.a)}<br>${L("Created by", "创建者")}: ${link(w.n, t.creator)}</p>` : `<p>${said}</p>`}
        <div class="acts">${shown ? `${swap ? `<button class="btn" id="l-trade" type="button">${L("Buy or sell on Swap", "在兑换页面买卖")}</button>` : `<a class="btn" href="https://www.clanker.world" target="_blank" rel="noreferrer">${L("Open Clanker's site to trade", "前往 Clanker 网站交易")}</a>`}${swap && document.getElementById("tokens") ? `<a class="btn ghost" href="#tokens/${w.id}/${w.a}">${L("Risk check", "风险分析")}</a>` : ""}` : ""}${mail ? `<a class="btn ghost" id="l-report" href="${esc(mail)}">${L("Report this token", "举报此代币")}</a>` : ""}</div>${shown && swap ? `<p class="small" style="margin-top:10px">${L(`Swap adds Cropwell's ${C.fee.bps / 100}% swap fee on top of the tax.`, `兑换页面在税之外另收 Cropwell 的 ${C.fee.bps / 100}% 兑换费。`)}</p>` : ""}<p class="hint" role="status">${esc(S.note)}</p></section>
      <aside>${mine && t.pair ? `<section class="panel"><h3>${L("Your creator fees", "你的创建者费用")}</h3><dl class="kv"><dt>${L("Ready to collect, from all your Clanker tokens in this pair", "可领取（你所有使用该交易对的 Clanker 代币）")}</dt><dd id="l-owed">${amt(t.owed, t.pair)}</dd></dl><div class="acts"><button class="btn" id="l-claim" type="button"${!t.owed || S.busy || !canSend() ? " disabled" : ""}>${L("Collect", "领取")}</button></div></section>` : ""}
      <section class="panel"><h3>${L("Transactions", "交易状态")}</h3><div id="m-log"></div></section></aside></div>`;
    if ($("#l-trade")) $("#l-trade").onclick = () => { if (here() !== S.chain) R.over(null); if (S.chain !== w.id) R.use(w.id); location.hash = "mainnet"; R.swapFor(w.a); };
    $("#m-wallet").onclick = () => { R.over(w.n); R.choose(); }; if ($("#l-claim")) $("#l-claim").onclick = () => claim(w.n, t.pair, () => load(w));
    R.log();
  }

  /* ---------- the form ---------- */
  const RISK = () => [
    L("Most new tokens are never traded much and end up worth nothing.", "大多数新代币几乎无人交易，最终一文不值。"),
    L("You are responsible for your token: its name, what you say about it and the laws where you live. Do not promise profits.", "你对自己的代币负责，包括名称、你的宣传内容以及你所在地的法律。不要承诺收益。"),
    L("The token runs on Clanker's contracts, not Cropwell's. Outside auditors checked them and left findings open. One key at Clanker controls the opening price and the settings for new launches.", "代币运行在 Clanker 的合约上，而非 Cropwell 的合约。外部审计机构检查过这些合约，但仍有未解决的问题。Clanker 的单个密钥控制开盘价和新发行的设置。"),
    L("A first buy is a real purchase: you can lose what you spend. Everyone can see it on the network, and buyers often distrust a creator who holds a lot.", "首次买入是真实购买，你可能会损失投入的资金。所有人都能在链上看到，创建者持有过多往往会让买家不信任。"),
    L("Cropwell does not check or promote launched tokens, and hides a token's page after a justified report.", "Cropwell 不会审查或推广已发行的代币，并会在举报属实后隐藏其页面。"),
  ];
  // Whether the two parts together stay within the highest tax.
  const fits = (creator, burn) => { try { CWLaunch.terms(C.launch, creator, burn); return true; } catch { return false; } };
  const steps = () => { const { min, max, step } = C.launch.creatorRate, out = []; for (let v = min; v <= max; v += step) out.push(v); return out; };
  function paint() {
    if (!$("#l-go")) return;
    const bad = wrong(), go = $("#l-go");
    $("#l-hint").textContent = S.note || (bad ? WHY()[bad] : "");
    go.textContent = !S.me ? L("Connect wallet", "连接钱包") : S.busy ? L("Working…", "处理中…") : L("Review launch", "核对发行"); go.disabled = S.busy || (!!S.me && !ready());
    const n = net(), r = chosen(), a = about(), buy = spend(); $("#l-rows").innerHTML = taxRows(r); $("#l-count").textContent = `${F.text.trim().length}/280`;
    $("#l-card").innerHTML = `${face(F.picture, F.symbol)}<b>${esc(F.name.trim() || L("Token name", "代币名称"))}</b><span class="soft">${esc(F.symbol || "SYMBOL")}</span>${a.text ? `<p>${esc(a.text)}</p>` : ""}${a.x ? `<p>@${esc(a.x)}</p>` : ""}<dl class="kv"><dt>${L("Tax on each trade", "每笔交易的税")}</dt><dd>${pct(P(r.tax))}</dd><dt>${L("Network", "网络")}</dt><dd>${n.name}</dd><dt>${L("Traded against", "交易对")}</dt><dd>${pairOf(n).sym}</dd><dt>${L("Your first buy", "你的首次买入")}</dt><dd>${buy ? amt(buy, n.own) : L("none", "无")}</dd><dt>${L("Liquidity", "流动性")}</dt><dd>${L("locked forever", "永久锁定")}</dd></dl>`;
    if ($("#l-bal")) $("#l-bal").textContent = S.bal[n.coin] == null ? "" : L("Balance: ", "余额：") + amt(S.bal[n.coin], n.own);
    if ($("#l-keep")) $("#l-keep").textContent = L(`You keep ${Math.max(0, 100 - F.others.reduce((x, o) => x + (o.pct || 0), 0))}% of your part.`, `你保留自己部分的 ${Math.max(0, 100 - F.others.reduce((x, o) => x + (o.pct || 0), 0))}%。`);
    root.querySelectorAll("[data-calm]").forEach((b) => b.setAttribute("aria-pressed", (b.dataset.calm === "1") === F.calm));
    root.querySelectorAll("[data-cr]").forEach((b) => b.setAttribute("aria-pressed", Number(b.dataset.cr) === F.creator)); root.querySelectorAll("[data-burn]").forEach((b) => b.setAttribute("aria-pressed", Number(b.dataset.burn) === F.burn));
    root.querySelectorAll("select,input,textarea,.seg button,.shares button,#m-wallet").forEach((x) => { const { cr, burn } = x.dataset; x.disabled = S.busy || (cr !== undefined && !fits(Number(cr), F.burn)) || (burn !== undefined && !fits(F.creator, Number(burn))); });
  }
  CW.drawLaunch = () => {
    const w = wanted(); if (w) return drawToken(w);
    F.seen = "";
    if (F.open === null) { root.innerHTML = `<section class="panel"><h2>${L("Launch a token", "发行代币")}</h2><progress></progress></section>`; if (F.why !== "asked") { F.why = "asked"; gate(); } return; }
    if (!F.open.length) { root.innerHTML = `<section class="panel"><h2>${L("Launching tokens is not open", "代币发行未开放")}</h2><p>${F.why === "country" ? L("It is not available where you are.", "你所在的地区不可用。") : L("Swaps and Earn work as usual.", "兑换和赚取利息功能照常可用。")}</p><div class="acts"><a class="btn" href="#mainnet">${L("Go to Swap", "前往兑换")}</a></div></section>`; return; }
    if (!F.open.includes(F.net)) F.net = F.open.includes(S.chain) ? S.chain : F.open[0];
    const n = net(), pair = pairOf(n); R.over(n);
    const step = (i, title, body) => `<section class="panel step"><h2><span aria-hidden="true">${i}</span>${title}</h2>${body}</section>`, picks = (name, list) => `<div class="seg" role="group" aria-label="${name}">${list.map(([attr, on, t]) => `<button type="button" ${attr} aria-pressed="${on}">${t}</button>`).join("")}</div>`;
    root.innerHTML = `<div class="bar"><h1 class="h2">${L("Launch a token", "发行代币")}</h1><div class="ctl"><button class="btn" id="m-wallet" type="button">${S.me ? short(S.me) : L("Connect wallet", "连接钱包")}</button></div></div>
      <p class="note" style="margin:0 0 18px;max-width:none">${C.launch.send !== true ? L("Launches are not open yet. You can fill in the form and see what a launch would look like, but this page sends nothing.", "发行尚未开放。你可以填写表单并查看发行的样子，但本页面不会发送任何内容。") : C.launch.preview ? L("Preview for testing: only the project owner's wallet can send. A launch from here is real and permanent.", "测试预览版：只有项目方的钱包可以发送。在此发行是真实且永久的。") : L("This creates a real token on a real network. It cannot be undone or deleted.", "这会在真实网络上创建真实的代币，无法撤销或删除。")}</p>
      <div class="cols"><div class="stack">
      ${step(1, L("Your token", "你的代币"), `
        <div class="f"><header><label for="l-name">${L("Name", "名称")}</label></header><div><input id="l-name" autocomplete="off" maxlength="32" value="${esc(F.name)}"></div></div>
        <div class="f"><header><label for="l-symbol">${L("Symbol", "符号")}</label></header><div><input id="l-symbol" autocomplete="off" autocapitalize="characters" maxlength="10" value="${esc(F.symbol)}"></div></div>
        <div class="f"><header><label for="l-file">${L("Picture, optional", "图片（可选）")}</label></header><div class="pick"><input id="l-file" type="file" accept="image/png,image/jpeg,image/webp">${F.picture ? `<button type="button" class="plain" id="l-nopic">${L("Remove", "移除")}</button>` : ""}</div></div>
        <p class="small" style="margin-top:8px">${L("Cropped to a small square and stored in the token itself. Use only a picture you have the right to use.", "图片会被裁剪为小方形并存入代币本身。请仅使用你有权使用的图片。")}</p>
        <div class="f"><header><label for="l-text">${L("Description, optional", "简介（可选）")}</label><span id="l-count"></span></header><div><textarea id="l-text" rows="3" maxlength="280">${esc(F.text)}</textarea></div></div>
        <div class="f"><header><label for="l-x">${L("X account, optional", "X 账号（可选）")}</label></header><div><input id="l-x" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="16" placeholder="@name" value="${esc(F.x)}"></div></div>`)}
      ${step(2, L("Network and pair", "网络和交易对"), `<h3>${L("Network", "网络")}</h3>${picks(L("Network", "网络"), F.open.map((k) => [`data-net="${k}"`, k === F.net, C.launchNet(k).name]))}
        <h3 style="margin-top:22px">${L("Traded against", "交易对")}</h3>${picks(L("Traded against", "交易对"), n.pairs.map((p) => [`data-pair="${p.sym}"`, p === pair, p.sym]))}
        <p class="small" style="margin-top:10px">${L("People buy your token with this asset, and your fees arrive in it. It is fixed at launch.", "人们用该资产购买你的代币，你的费用也以它支付。发行后不可更改。")}</p>`)}
      ${step(3, L("Fees and protection", "费用和保护"), `<h3>${L("Your fee from each buy and sell", "你从每笔买卖中获得的费用")}</h3>
        ${picks(L("Your fee from each buy and sell", "你从每笔买卖中获得的费用"), steps().map((v) => [`data-cr="${v}"`, v === F.creator, pct(v / 1e6)]))}
        <p class="small" style="margin-top:10px">${L("Fixed forever at launch. A higher fee makes your token more expensive to trade.", "发行后永久固定。费用越高，交易你的代币就越贵。")}</p>
        <h3 style="margin-top:22px">${L("Automatic burn, optional", "自动销毁（可选）")}</h3>${picks(L("Automatic burn, optional", "自动销毁（可选）"), C.launch.burnRates.map((v) => [`data-burn="${v}"`, v === F.burn, v ? pct(v / 1e6) : L("Off", "关闭")]))}
        <p class="small" style="margin-top:10px">${L("Clanker's contract takes this part of every buy and sell in your token and sends it where nobody can ever use it. It makes trading dearer and does not guarantee any price. Fixed at launch, and the whole tax is at most 5%.", "Clanker 的合约会从每次买卖中扣除这部分代币，并转至任何人都无法动用的地址。这会提高交易成本，且不保证任何价格。发行后不可更改，总税率最高 5%。")}</p>
        <dl class="kv" id="l-rows"></dl>
        <h3 style="margin-top:22px">${L("Share your part, optional", "分享你的部分（可选）")}</h3>
        <div class="shares">${F.others.map((o, i) => `<div class="f"><header><label for="l-w${i}">${L("Wallet address", "钱包地址")}</label><button type="button" class="plain" data-drop="${i}">${L("Remove", "移除")}</button></header><div><input id="l-w${i}" data-w="${i}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="42" placeholder="0x…" value="${esc(o.address)}"><input data-p="${i}" class="pc" inputmode="numeric" maxlength="2" aria-label="${L("Percent", "百分比")}" value="${o.pct || ""}"><b>%</b></div></div>`).join("")}
        ${F.others.length < CWLaunch.MAX_OTHERS ? `<button type="button" class="btn ghost" id="l-more">${L("Add a wallet", "添加钱包")}</button>` : ""}</div>
        <p class="small" style="margin-top:10px"><span id="l-keep"></span> ${L("Up to three more wallets. Each one collects its own share.", "最多再添加三个钱包，每个钱包自行领取。")}</p>
        <h3 style="margin-top:22px">${L("Protection against bots", "防机器人保护")}</h3>${picks(L("Protection against bots", "防机器人保护"), [['data-calm="1"', F.calm, L("On", "开启")], ['data-calm="0"', !F.calm, L("Off", "关闭")]])}
        <p class="small" style="margin-top:10px">${L("When on, the tax starts at 99% and falls to the normal rate within 20 seconds, so bots that buy first gain little. The extra part goes to Clanker.", "开启后，税率从 99% 开始，在 20 秒内降至正常税率，使抢先买入的机器人难以获利。多出的部分归 Clanker。")}</p>`)}
      ${step(4, L("Your first buy, optional", "你的首次买入（可选）"), canBuy(n) ? `<div class="f"><header><label for="l-first">${L("Spend", "支付")}</label><span id="l-bal"></span></header><div><input id="l-first" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(F.first)}"><b>${n.coin}</b></div></div>
        <p class="small" style="margin-top:8px">${L("Buys your own token in the same transaction as the launch, before anyone else can. The review shows how many tokens you get.", "在发行的同一笔交易中买入你自己的代币，先于其他人。核对页面会显示你获得的数量。")}</p>` : `<p>${n.launch.adapter ? L(`Choose ${n.coin} as the pair to buy in the launch itself.`, `如需在发行时买入，请选择 ${n.coin} 作为交易对。`) : L("Not available on this network.", "该网络不支持。")}</p>`)}
      ${step(5, L("Review and sign", "核对并签名"), `<label style="display:flex;gap:10px;margin-top:14px"><input type="checkbox" id="l-ok" style="min-height:0;width:22px;height:22px;flex:none"${F.ok ? " checked" : ""}><span>${L("I may use this name and picture, they do not copy a brand, person or other token, and I know this cannot be undone.", "我有权使用该名称和图片，它们没有仿冒任何品牌、人物或其他代币，并且我知道此操作无法撤销。")}</span></label>
        <p class="hint" id="l-hint" role="status"></p><div class="acts"><button class="btn big" id="l-go" type="button"></button></div>
        <p class="small" style="margin-top:10px">${L("The review tries the launch on the network first, without sending anything.", "核对时会先在网络上试运行，不会发送任何内容。")}</p>`)}</div>
      <aside><section class="panel"><h3>${L("Preview", "预览")}</h3><div id="l-card" class="tcard"></div></section>
      <section class="panel"><h3>${L("Your creator fees", "你的创建者费用")}</h3><div id="l-fees"></div></section>
      ${launched().length ? `<section class="panel"><h3>${L("Launched from this device", "从此设备发行")}</h3><ul class="risk">${launched().map((t) => `<li><a href="#launch/${t.id}/${esc(t.a)}">${esc(t.s)}</a> <span class="small">${C.launchNet(t.id).name}</span></li>`).join("")}</ul></section>` : ""}
      <section class="panel"><h3>${L("Before you launch", "发行之前")}</h3><ul class="risk">${RISK().map((t) => `<li>${t}</li>`).join("")}</ul></section>
      <section class="panel"><h3>${L("Contracts", "合约")}</h3><dl class="kv"><dt>${L("Clanker factory", "Clanker 工厂合约")}</dt><dd>${link(n, n.launch.factory, short(n.launch.factory))}</dd></dl><p class="small" style="margin-top:14px">${L("Cropwell is not connected with Clanker.", "Cropwell 与 Clanker 没有关联。")}</p></section>
      <section class="panel"><h3>${L("Transactions", "交易状态")}</h3><div id="m-log"></div></section></aside></div>`;
    $("#m-wallet").onclick = R.choose;
    const type = (el, f) => { el.oninput = (e) => { f(e.target); S.note = ""; paint(); }; }, pick = (attr, f) => root.querySelectorAll(`[data-${attr}]`).forEach((b) => { b.onclick = () => { S.note = ""; f(b.dataset[attr]); }; });
    type($("#l-name"), (x) => { F.name = x.value; }); type($("#l-symbol"), (x) => { F.symbol = x.value = x.value.toUpperCase(); });
    type($("#l-text"), (x) => { F.text = x.value.replace(/\s*\n\s*/g, " "); }); type($("#l-x"), (x) => { F.x = x.value; }); if ($("#l-first")) type($("#l-first"), (x) => { F.first = x.value; });
    root.querySelectorAll("[data-w]").forEach((el) => type(el, (x) => { F.others[x.dataset.w].address = x.value.trim(); })); root.querySelectorAll("[data-p]").forEach((el) => type(el, (x) => { x.value = x.value.replace(/\D/g, ""); F.others[x.dataset.p].pct = Number(x.value); }));
    pick("net", (k) => { F.net = k; F.pair = F.first = ""; draw(); }); pick("pair", (k) => { F.pair = k; draw(); }); pick("cr", (v) => { F.creator = Number(v); paint(); }); pick("burn", (v) => { F.burn = Number(v); paint(); }); pick("calm", (v) => { F.calm = v === "1"; paint(); }); pick("drop", (i) => { F.others.splice(i, 1); draw(); });
    if ($("#l-more")) $("#l-more").onclick = () => { F.others.push({ address: "", pct: 0 }); draw(); $(`#l-w${F.others.length - 1}`).focus(); };
    $("#l-file").onchange = async (e) => { const file = e.target.files[0]; if (!file) return; try { F.picture = await shrink(file); S.note = ""; } catch { F.picture = ""; S.note = WHY().picture; } draw(); }; if ($("#l-nopic")) $("#l-nopic").onclick = () => { F.picture = ""; draw(); };
    $("#l-ok").onchange = (e) => { F.ok = e.target.checked; paint(); };
    $("#l-go").onclick = () => S.me ? review() : R.choose();
    R.log(); paint(); owing(); paintOwed();
  };
}
