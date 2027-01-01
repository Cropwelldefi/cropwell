/* global ethers, CWMainnet, CWVault, CWRates */
// Earn with real money: the list of options (mainnet-rates.js), deposits into each vault straight from the user's wallet, and staking.
// Vaults: no Cropwell fee. Staking is a swap (mainnet.js) with the usual swap fee. Cropwell holds nothing in either case.
{
  const CW = window.CW, { L } = CW, R = CW.real, { S, esc, short } = R, $ = (s) => document.querySelector(s), root = $("#mainnet");
  const E = { mode: "deposit", text: "", pos: null, id: null, backing: {} };
  const vault = () => CWRates.LIST.find((o) => o.id === E.id), sym = () => vault().asset, dec = () => R.chain().tokens[sym()].dec, loc = () => CW.lang === "zh" ? "zh-CN" : "en-US";
  const show = (x, digits = 6) => { const n = Number(ethers.formatUnits(x, dec())); return (n && n < 1 ? n.toLocaleString(loc(), { maximumSignificantDigits: digits }) : n.toLocaleString(loc(), { maximumFractionDigits: digits })) + " " + sym(); };
  const pct = (n) => n.toLocaleString(loc(), { maximumFractionDigits: 2 }) + "%";
  const amount = () => { const t = E.text.trim().replace(",", "."); if (!/^\d*\.?\d*$/.test(t) || !/\d/.test(t) || (t.split(".")[1] || "").length > dec()) return null; const x = ethers.parseUnits(t.replace(/\.$/, "") || "0", dec()); return x > 0n ? x : null; };
  // A deposit in WETH can also use ETH, after leaving a little for the network cost.
  const SPARE = 5n * 10n ** 14n, limit = () => !E.pos ? null : E.mode === "deposit" ? E.pos.wallet + (E.pos.eth > SPARE ? E.pos.eth - SPARE : 0n) : E.pos.worth;
  const at = () => ({ ethers, chain: CWMainnet.withVault(vault()), runner: S.signer, me: S.me });

  const WHY = () => ({
    "more than the deposit": L("That is more than you have in the vault.", "超过你在金库中的金额。"),
    "the price moved": L("The numbers changed. Review it again.", "数字已变动，请重新核对。"),
  });
  const explain = (e) => {
    if (e?.code === "UNSAFE_VAULT") return WHY()[e.why] || L("Stopped: the vault does not look as expected.", "已停止：金库与预期不符。");
    if (e?.dry) return E.mode === "deposit" ? L("The network says this deposit would fail. The vault may not be accepting deposits, or you need a little ETH for the network cost. Nothing was sent.", "网络提示该存款会失败。金库可能暂不接受存款，或你需要少量 ETH 支付网络费用。未发送任何交易。")
      : L("The network says this withdrawal would fail. The vault may not have enough free money right now. Try a smaller amount or try later. Nothing was sent.", "网络提示该取款会失败。金库当前的可用资金可能不足，请减少数量或稍后再试。未发送任何交易。");
    return R.explain(e);
  };

  /* ---------- data ---------- */
  async function stats() {
    const v = vault(), done = () => { if (E.id === v.id) facts(); };
    CWRates.load(v).then(done); if (!v.swap) CWRates.limits(v.chain).then(() => { if (E.id === v.id) paint(); }); if (v.swap || E.backing[v.id]) return;
    E.backing[v.id] = await CWRates.backing(v).catch(() => null); done();
  }
  async function position() {
    if (!S.me) { E.pos = null; return; }
    const id = E.id, me = S.me, p = await CWVault.read(at()); if (id === E.id && me === S.me) E.pos = p;
  }
  let seen = "";
  function sync() {
    const now = S.me ? S.chain + S.me + E.id : ""; if (now === seen) return;
    seen = now; E.pos = null; if (now) position().catch((e) => { S.note = explain(e); }).then(() => { facts(); paint(); });
  }
  // On the list: what the connected account has in each vault on the connected network.
  async function held() {
    const who = S.chain + S.me; if (!S.me) { CWRates.held = null; return; }
    const out = {}; await Promise.all(CWMainnet.vaults.filter((v) => v.chain === S.chain).map(async (v) => {
      const c = new ethers.Contract(v.address, CWVault.VAULT, S.signer), n = await c.balanceOf(S.me); if (!n) return;
      out[v.id] = Number(ethers.formatUnits(await c.previewRedeem(n), R.chain().tokens[v.asset].dec)).toLocaleString(loc(), { maximumSignificantDigits: 5 }) + " " + v.asset;
    }));
    for (const v of CWMainnet.stakes) { const n = v.chain === S.chain && S.bal[v.asset]; if (n) out[v.id] = Number(ethers.formatUnits(n, R.tok(v.asset).dec)).toLocaleString(loc(), { maximumSignificantDigits: 5 }) + " " + v.asset; }
    if (who === S.chain + S.me) { CWRates.held = out; CWRates.rows(out); }
  }

  /* ---------- review and send ---------- */
  async function review() {
    const a = amount(); if (S.busy || !a) return;
    S.busy = true; S.note = ""; paint();
    try {
      await R.attach(); await position();
      if (a > limit()) throw new Error(L("That is more than you have.", "超过你的可用金额。"));
      // Asked again before an approval, so nobody pays for one when the vault would refuse the deposit.
      if (E.mode === "deposit") { await CWRates.limits(vault().chain, true); if (full(a)) throw new Error(fullText()); }
      const plan = await (E.mode === "deposit" ? CWVault.planDeposit : CWVault.planWithdraw)({ ...at(), amount: a });
      if (!plan.approve && !plan.wrap) await dry(plan);
      plan.of = E.id; S.busy = false; paint(); sheet(plan);
    } catch (e) { S.busy = false; S.note = explain(e); paint(); }
  }
  async function dry(plan, here = at()) { try { return await CWVault.prepare({ ...here, plan }); } catch (e) { throw e.code === "UNSAFE_VAULT" || e.code === "INSUFFICIENT_FUNDS" ? e : Object.assign(new Error("dry"), { dry: true }); } }
  function sheet(plan) {
    const box = $("#pick"), n = R.chain(), v = vault(), put = plan.kind === "deposit", steps = [plan.wrap && L(`turn ${show(plan.wrap, dec()).replace(" WETH", " ETH")} into WETH`, `将 ${show(plan.wrap, dec()).replace(" WETH", " ETH")} 换成 WETH`), plan.approve && L(`let the vault take exactly ${show(plan.amount, dec())}`, `授权金库使用 ${show(plan.amount, dec())}（仅此数量）`), L("deposit", "存入")].filter(Boolean);
    box.innerHTML = `<h3>${put ? L("Check this deposit", "核对存款") : L("Check this withdrawal", "核对取款")}</h3>
      <dl class="kv"><dt>${put ? L("You deposit", "存入") : L("You receive about", "约可收到")}</dt><dd>${show(plan.amount, dec())}</dd><dt>${L("Vault", "金库")}</dt><dd>${v.name}</dd><dt>${L("Network", "网络")}</dt><dd>${n.name}</dd>
      <dt>${L("Cropwell fee", "Cropwell 费用")}</dt><dd>${L("none", "无")}</dd><dt>${L("Vault fee on earnings", "金库对收益的收费")}</dt><dd>${pct(E.pos.perfPct)}</dd><dt>${L("Vault fee per year on deposits", "金库对存款的年费")}</dt><dd>${pct(E.pos.yearlyPct)}</dd><dt>${L("Network cost", "网络费用")}</dt><dd>${L("shown in your wallet", "见钱包")}</dd></dl>
      <p class="small" style="margin-top:12px">${L("The vault contract", "金库合约")}: <a href="${n.scan}/address/${v.address}" target="_blank" rel="noreferrer" style="overflow-wrap:anywhere">${v.address}</a></p>
      ${put ? `<p class="note">${L("You can lose some or all of this money. Nobody insures it, the rate is not promised, and a withdrawal can have to wait.", "你可能损失部分或全部资金。没有保险，收益率没有承诺，取款也可能需要等待。")}</p>` : ""}
      ${put && steps.length > 1 ? `<p class="small" style="margin-top:12px">${L(`Your wallet will ask ${steps.length} times: `, `钱包会请求 ${steps.length} 次：`)}${steps.map((t, i) => `${i + 1}. ${t}`).join("; ")}.</p>` : ""}
      <button class="btn" data-ok>${!put ? L("Withdraw", "取出") : plan.approve ? L("Approve and deposit real funds", "授权并存入真实资金") : L("Deposit real funds", "存入真实资金")}</button><button class="btn ghost" data-x>${L("Cancel", "取消")}</button>`;
    box.querySelector("[data-x]").onclick = () => box.close(); box.querySelector("[data-ok]").onclick = () => { box.close(); run(plan); }; box.showModal();
  }
  async function run(plan) {
    if (S.busy || plan.of !== E.id) return;
    S.busy = true; S.note = ""; paint();
    try {
      const who = S.me; await R.attach(); if (S.me !== who) throw new Error(L("The wallet account changed. Start again.", "钱包账户已更改，请重新开始。"));
      // Fixed here, so opening another vault halfway cannot redirect the remaining steps.
      const here = at();
      if (plan.wrap) { const eth = show(plan.wrap, dec()).replace(" WETH", " ETH"); await R.track(L(`Turn ${eth} into WETH`, `将 ${eth} 换成 WETH`), () => CWVault.wrap({ ...here, amount: plan.wrap })); }
      if (plan.approve) await R.track(L(`Allow ${show(plan.amount, dec())}`, `授权 ${show(plan.amount, dec())}`), () => CWVault.approve({ ...here, amount: plan.amount }));
      // Right after an approval, the wallet's network node can lag a few seconds behind.
      let tx; for (let i = 0; !tx; i++) try { tx = await dry(plan, here); } catch (e) { if (!(plan.approve || plan.wrap) || !e.dry || i > 3) throw e; await new Promise((r) => setTimeout(r, 1500)); }
      await R.track(plan.kind === "deposit" ? L(`Deposit ${show(plan.amount)}`, `存入 ${show(plan.amount)}`) : L(`Withdraw ${show(plan.amount)}`, `取出 ${show(plan.amount)}`), () => here.runner.sendTransaction(tx));
      E.text = "";
    } catch (e) { S.note = explain(e); }
    S.busy = false;
    try { if (vault() && !vault().swap) await position(); } catch { /* the old position stays on screen; the list shows the outcome */ }
    R.draw();
  }

  async function unwrap() {
    if (S.busy) return; S.busy = true; S.note = ""; paint();
    try { await R.attach(); await position(); const n = E.pos.wallet; if (n) await R.track(L(`Turn ${show(n)} into ETH`, `将 ${show(n)} 换成 ETH`), () => CWVault.unwrap({ ...at(), amount: n })); } catch (e) { S.note = explain(e); }
    S.busy = false; try { await position(); } catch { /* the old balance stays on screen */ } R.draw();
  }

  /* ---------- screen ---------- */
  // A deposit above what the vault can take now is refused by the vault itself. See rooms() in mainnet-vault.js.
  const full = (a) => { const room = CWRates.stats[vault().id]?.room; return room != null && a > room; };
  const fullText = () => CWRates.closed(vault()) ? L(`This vault is not taking deposits right now, because its loans have reached a limit set by ${vault().by}. This limit does not apply to withdrawals. It can open again at any time.`, `该金库的贷款已达到 ${vault().by} 设定的上限，目前不接受存款。此上限不影响取款。金库随时可能重新开放。`)
    : L(`The vault takes at most ${show(CWRates.stats[vault().id].room, 4)} more right now.`, `该金库目前最多还能接受 ${show(CWRates.stats[vault().id].room, 4)}。`);
  function facts() {
    if (!$("#e-facts")) return;
    const v = vault(), x = CWRates.stats[v.id] || {}, none = x.done ? L("not available", "暂无") : "…", p = E.pos, rate = (n) => n == null ? none : CWRates.pct(n), b = E.backing[v.id];
    const recent = v.swap ? [L("APR, recent", "APR，近期"), L("APY, recent", "APY，近期")] : [L("APR, past 7 days", "APR，过去 7 天"), L("APY, past 7 days", "APY，过去 7 天")], back = CWRates.monthsBack(CWRates.COST, x.week);
    $("#e-facts").innerHTML = `<dt>${recent[0]}</dt><dd class="rate">${rate(x.week == null ? null : CWRates.aprOf(x.week))}</dd><dt>${recent[1]}</dt><dd>${rate(x.week)}</dd>${v.swap ? `<dt>${L("Fees to stake and unstake", "质押加赎回的费用")}</dt><dd>${L("about ", "约 ")}${CWRates.pct(CWRates.COST)}</dd><dt>${L("Rewards needed to cover them", "抵消费用所需时间")}</dt><dd>${back == null ? none : CWRates.months(back)}</dd>` : `<dt>${L("APY, past 30 days", "APY，过去 30 天")}</dt><dd>${rate(x.month)}</dd><dt>${L("In the vault, from all users", "金库总额（全部用户）")}</dt><dd>${x.total != null ? CWRates.big(x.total, v) : none}</dd><dt>${L("Free to withdraw now, for all users", "当前可取总额（全部用户）")}</dt><dd>${x.free != null && x.total ? `${CWRates.big(x.free, v)} (${pct(100 * Number(x.free) / Number(x.total))})` : none}</dd>`}`;
    if (v.swap) return;
    $("#e-back").innerHTML = b && !b.length ? `<dt>${L("Morpho lists no loans from this vault right now.", "Morpho 目前未列出该金库的贷款。")}</dt><dd></dd>` : b ? b.slice(0, 6).map(([n, y]) => `<dt>${esc(n)}</dt><dd>${pct(100 * y)}</dd>`).join("") + (b.length > 6 ? `<dt>${L(`${b.length - 6} more`, `其他 ${b.length - 6} 种`)}</dt><dd>${pct(100 * b.slice(6).reduce((n, [, y]) => n + y, 0))}</dd>` : "") : `<dt>${b === null ? L("Morpho did not answer. See the vault's page there.", "Morpho 未响应，请查看其网站上的金库页面。") : "…"}</dt><dd></dd>`;
    const w = $("#e-unwrap"); if (w) { w.hidden = !p?.wallet; w.disabled = S.busy; }
    $("#e-pos").textContent = p ? show(p.worth) : "–";
  }
  function paint() {
    if (!$("#e-go")) return;
    const a = amount(), max = limit(), over = a && max != null && a > max, put = E.mode === "deposit";
    $("#e-bal").textContent = max == null ? "–" : show(max);
    $("#e-hint").textContent = S.note || (E.text && !a ? L("Enter a number above zero.", "请输入大于零的数字。") : over ? L("That is more than you have.", "超过你的可用金额。") : put && (CWRates.closed(vault()) || (a && full(a))) ? fullText() : "");
    const go = $("#e-go"); go.textContent = !S.me ? L("Connect wallet", "连接钱包") : S.busy ? L("Working…", "处理中…") : put ? L("Review deposit", "核对存款") : L("Review withdrawal", "核对取款"); go.disabled = S.busy || (!!S.me && (!a || over || !E.pos || (put && full(a))));
    root.querySelectorAll("select,input,.seg button,#m-wallet,#e-max").forEach((x) => { x.disabled = S.busy; });
  }
  // Risks that belong to one option.
  const OWN = () => ({
    "steakhouse-usdg": L("In December 2026 more than half of these loans were backed by USDe, a synthetic dollar, and most of the rest by tokenized private credit. An outside review by Pharos found that a large part is priced by a single or delayed source, or by its own issuer. Treat it as riskier than the vaults backed by Bitcoin and ETH.", "2026 年 12 月，这些贷款一半以上由合成美元 USDe 支撑，其余大部分由代币化私募信贷支撑。Pharos 的外部评估发现，很大一部分由单一或延迟的来源、或由发行方自行定价。其风险高于由比特币和 ETH 支撑的金库。"),
    "yearn-stonk-usdg": L("Stock prices can jump while stock markets are closed, and tokenized stocks can be hard to sell quickly. In December 2026 almost all of the money was lent against USDe, a synthetic dollar.", "股市休市期间股价可能跳空，代币化股票也可能难以快速卖出。2026 年 12 月，几乎所有资金都借给了以合成美元 USDe 作抵押的借款人。"),
    "steakhouse-high-yield-usdc": L("Part of the security is tokenized private credit, which can take weeks to turn into cash and is priced by its issuer or few sources. Smaller coins and tokenized stocks can fall sharply.", "部分抵押品是代币化私募信贷，可能需要数周才能变现，且由发行方或少数来源定价。较小的币种和代币化股票可能大幅下跌。"),
    "clearstar-cbassets": L("More than half of the loans were backed by XRP in December 2026. The manager itself says that several of these coins trade thinly on Base, so selling them in a crisis can be hard.", "2026 年 12 月，超过一半的贷款由 XRP 支撑。管理方自己也说明，其中一些币种在 Base 上交易清淡，危机时可能难以卖出。"),
    "clearstar-base-rwa": L("Tokenized private credit can take weeks to turn into cash and is priced by its issuer or few sources. If a borrower's business fails, the token can lose value at once. Treat this as one of the riskiest options here.", "代币化私募信贷可能需要数周才能变现，且由发行方或少数来源定价。如果借款企业倒闭，代币可能立即贬值。这是此处风险最高的选项之一。"),
    "gauntlet-weth-balanced": L("Some of the security is restaked ETH, which carries extra risk on top of staking.", "部分抵押品是再质押 ETH，在质押风险之外还有额外风险。"),
    "moonwell-frontier-cbbtc": L("Much of the money is lent against LBTC, a staked Bitcoin token. In August 2026 another Moonwell product, its own lending market on Base, lost about $8.7 million in an attack.", "大部分资金借给了以 LBTC（一种质押比特币代币）作抵押的借款人。2026 年 8 月，Moonwell 的另一产品，即其在 Base 上的借贷市场，在一次攻击中损失约 870 万美元。"),
  });
  const COIN = () => ({ USDC: L("Circle can freeze USDC.", "Circle 可以冻结 USDC。"), USDG: L("Paxos can freeze USDG.", "Paxos 可以冻结 USDG。"), EURC: L("Circle can freeze EURC. It follows the euro, so its dollar value moves.", "Circle 可以冻结 EURC。它跟随欧元，因此其美元价值会波动。"), WETH: L("You deposit and get back WETH, which is ETH in token form. Its dollar value moves with ETH.", "你存入和取回的都是 WETH，即代币形式的 ETH。其美元价值随 ETH 涨跌。"), cbBTC: L("cbBTC is Bitcoin held by Coinbase. You depend on Coinbase, and its dollar value moves with Bitcoin.", "cbBTC 是由 Coinbase 托管的比特币。你需要依赖 Coinbase，且其美元价值随比特币涨跌。") });
  const RISK = (v) => [
    OWN()[v.id],
    L("The vault lends your money through Morpho to borrowers who leave other assets as security. If that security falls in price too fast or is priced wrongly, depositors share the loss.", "金库通过 Morpho 把你的资金借给以其他资产作抵押的借款人。如果抵押品跌得太快或定价有误，损失由存款人分担。"),
    L("Withdrawals are paid from money that is not lent out. When little is free, you may have to wait.", "取款来自尚未借出的资金。可用资金不足时，你可能需要等待。"),
    v.small && L("This vault is small, so a few large depositors can take out most of the free money, and its rate can jump.", "该金库规模较小，少数大额存款人就可能取走大部分可用资金，收益率也可能大幅波动。"),
    L(`${v.by}, not Cropwell, decides where the vault lends and can change that, and can add fees.`, `资金借往何处由 ${v.by} 决定，而非 Cropwell；其可以更改，也可以增加收费。`),
    COIN()[v.asset],
    L("Morpho's contracts were reviewed by several outside auditors. An audit lowers the risk of a bug and does not remove it.", "Morpho 的合约经过多家外部机构审计。审计可以降低漏洞风险，但不能消除。"),
  ].filter(Boolean);
  const list = (items) => `<ul class="risk">${items.map((t) => `<li>${t}</li>`).join("")}</ul>`, backLink = () => `<a class="back" href="#earn">← ${L("All options", "全部选项")}</a>`;
  const ABOUT = () => ({
    "lido-wsteth": L("Lido spreads the ETH over many professional operators and keeps part of the rewards as its fee.", "Lido 将 ETH 分配给众多专业运营者，并保留部分奖励作为费用。"),
    "coinbase-cbeth": L("Coinbase, a listed US exchange, stakes the ETH itself and keeps part of the rewards as its commission.", "美国上市交易所 Coinbase 自行质押这些 ETH，并保留部分奖励作为佣金。"),
    "rocket-pool-reth": L("Rocket Pool lets independent operators run the staking computers. They put in ETH of their own, and keep part of the rewards.", "Rocket Pool 由独立运营者运行质押节点。运营者需投入自己的 ETH，并保留部分奖励。"),
  });
  const STAKE_RISK = (v) => [
    L("The price of ETH can fall by more than the rewards.", "ETH 价格的跌幅可能超过奖励。"),
    L(`${v.asset} can trade below the ETH it stands for, above all when many people sell at once. Unstaking here means selling it at the market price of that moment.`, `${v.asset} 的交易价可能低于其对应的 ETH，尤其在许多人同时卖出时。在此赎回即按当时的市场价卖出。`),
    { "coinbase-cbeth": L("You depend on one company. If Coinbase fails or is ordered to stop, the token can lose value.", "你依赖于单一公司。如果 Coinbase 倒闭或被勒令停止，该代币可能贬值。"), "rocket-pool-reth": L("Little rETH is traded on Base, so a large amount can lose noticeably on the price. The review shows it before you sign.", "Base 上的 rETH 交易量较少，大额交易可能在价格上有明显损失。签名前的核对页会显示。") }[v.id],
    L(`Computers that stake the ETH can be fined by the network, and ${v.by}'s contracts or the bridge to Base can have a bug.`, `质押 ETH 的节点可能被网络罚没，${v.by} 的合约或连接 Base 的跨链桥也可能存在漏洞。`),
  ].filter(Boolean);
  // Staking is the swap form with both tokens fixed: mainnet.js fills in the m-… fields, checks the quote and sends it.
  function drawStake(v) {
    if (S.chain !== v.chain && !S.busy) return R.use(v.chain);
    const put = E.mode === "deposit", [from, to] = put ? ["ETH", v.asset] : [v.asset, "ETH"], other = S.chain !== v.chain || S.from !== from || S.to !== to, n = CWMainnet.chains[v.chain], t = n.tokens[v.asset], fee = CWMainnet.fee.bps / 100;
    // A trade that is still open in the wallet keeps its tokens; this form waits for it.
    if (other && !S.busy) { Object.assign(S, { from, to, text: "", linked: false }); R.reprice(); }
    S.act = put ? { title: L("Check this stake", "核对质押"), go: L("Review stake", "核对质押"), ok: L("Stake real funds", "质押真实资金") } : { title: L("Check this unstake", "核对赎回"), go: L("Review unstake", "核对赎回") };
    root.innerHTML = `${backLink()}<div class="bar"><h1 class="h2">${v.name}</h1><div class="ctl"><button class="btn" id="m-wallet" type="button">${S.me ? short(S.me) : L("Connect wallet", "连接钱包")}</button></div></div>
      <p class="note" style="margin:0 0 18px;max-width:none">${L("This uses real money, and you can lose it. The price of ETH moves every day.", "这会使用真实资金，你可能会亏损。ETH 的价格每天都在变动。")}</p>
      <div class="cols"><section class="panel"><h2>${L("Stake ETH on Base", "在 Base 上质押 ETH")}</h2><p class="small">${ABOUT()[v.id]} ${L(`You get ${v.asset}. Rewards are added to what each one is worth in ETH, so the number of tokens stays the same.`, `你会得到 ${v.asset}。奖励计入每枚代币对应的 ETH 数量，因此代币数量不变。`)}</p>
        <dl class="kv" id="e-facts"></dl>
        <div class="seg"><span class="sr">${L("Action", "操作")}</span>${[["deposit", L("Stake", "质押")], ["withdraw", L("Unstake", "赎回")]].map(([k, x]) => `<button type="button" data-em="${k}" aria-pressed="${k === E.mode}">${x}</button>`).join("")}</div>
        ${other && S.busy ? `<p class="note">${L("Another transaction is still open. Finish it in your wallet first.", "另一笔交易仍在进行，请先在钱包中完成。")}</p>` : S.ready === false ? `<p class="note">${L("Staking is not open right now, because the price service is closed.", "报价服务已关闭，目前无法质押。")}</p>` : `
        <div class="f"><header><label for="m-amt">${put ? L("You stake", "质押") : L("You unstake", "赎回")}</label><span>${L("Balance", "余额")} <span id="m-bal">–</span></span></header><div><input id="m-amt" inputmode="decimal" autocomplete="off" placeholder="0.0" value="${esc(S.text)}"><button type="button" id="m-max">${L("Max", "最大")}</button><b>${from}</b></div></div>
        <div class="f"><header><span>${L("You receive about", "约可收到")}</span></header><div><output id="m-got">–</output><b>${to}</b></div></div>
        <dl class="kv" id="m-info"></dl><p class="hint" id="m-hint" role="status"></p><div class="acts"><button class="btn big" id="m-go" type="button"></button></div>`}
        <p class="small" style="margin-top:14px">${L(`This is a swap on Base through 0x, at the market price. Cropwell's ${fee}% swap fee applies both ways. You can unstake at any time by swapping back, without a waiting period.`, `这是通过 0x 在 Base 上按市场价进行的兑换。质押和赎回时均收取 Cropwell 的 ${fee}% 兑换费。你可以随时换回，无需等待期。`)}</p></section>
      <aside><section class="panel"><h3>${L("How you can lose money", "可能亏损的情况")}</h3>${list(STAKE_RISK(v))}</section>
      <section class="panel"><h3>${L("Contract", "合约")}</h3><dl class="kv"><dt>${v.asset}</dt><dd><a href="${n.scan}/token/${t.address}" target="_blank" rel="noreferrer">${short(t.address)}</a></dd></dl><p class="small" style="margin-top:14px">${L(`Cropwell is not connected with ${v.by}. The rate comes from ${v.by}, which sees your internet address when this page asks for it.`, `Cropwell 与 ${v.by} 没有关联。收益率来自 ${v.by}，本页请求数据时对方会看到你的网络地址。`)}</p></section>
      <section class="panel"><h3>${L("Transactions", "交易状态")}</h3><div id="m-log"></div></section></aside></div>`;
    $("#m-wallet").onclick = R.choose;
    root.querySelectorAll("[data-em]").forEach((b) => { b.onclick = () => { E.mode = b.dataset.em; S.note = ""; CW.drawEarn(); }; });
    if ($("#m-go")) {
      $("#m-amt").oninput = (e) => { S.text = e.target.value; R.reprice(); };
      $("#m-max").onclick = () => { const m = R.spendable(); if (m == null) return; S.text = ethers.formatUnits(m, R.tok(from).dec); $("#m-amt").value = S.text; R.reprice(); };
      $("#m-go").onclick = () => S.me ? R.review() : R.choose();
    }
    R.log(); R.paint(); facts(); stats();
  }
  CW.drawEarn = () => {
    const want = location.hash.split("/")[1] || null; if (want !== E.id) { Object.assign(E, { id: want, text: "", mode: "deposit", pos: null }); S.note = ""; seen = ""; }
    const v = vault(); if (!v) { E.id = null; CWRates.draw(root, CWRates.held); held().catch(() => {}); return; }
    if (v.swap) return drawStake(v);
    if (S.chain !== v.chain) return R.use(v.chain);
    const n = R.chain(), page = `https://app.morpho.org/${v.chain === "8453" ? "base" : "robinhood-chain"}/vault/${v.address}`, link = (a, t) => `<a href="${n.scan}/address/${a}" target="_blank" rel="noreferrer">${t}</a>`;
    root.innerHTML = `${backLink()}<div class="bar"><h1 class="h2">${v.name}</h1><div class="ctl"><button class="btn" id="m-wallet" type="button">${S.me ? short(S.me) : L("Connect wallet", "连接钱包")}</button></div></div>
      <p class="note" style="margin:0 0 18px;max-width:none">${L("This page uses real money, and you can lose it. This is not a bank account: nothing is insured or guaranteed.", "此页面使用真实资金，你可能会亏损。这不是银行存款：没有保险，也没有任何保证。")}</p>
      <div class="cols"><section class="panel"><h2>${L(`${sym()} on ${n.name}`, `${n.name} 上的 ${sym()}`)}</h2><p class="small">${CWRates.BACK()[v.id]}. ${L(`You lend ${sym()} through a vault on Morpho, run by ${v.by}. The money goes from your wallet to the vault, and only your wallet can take it out.`, `你通过 Morpho 上由 ${v.by} 管理的金库出借 ${sym()}。资金从你的钱包直接进入金库，只有你的钱包可以取出。`)}</p>
        <div class="seg"><span class="sr">${L("Action", "操作")}</span>${[["deposit", L("Deposit", "存入")], ["withdraw", L("Withdraw", "取出")]].map(([k, t]) => `<button type="button" data-em="${k}" aria-pressed="${k === E.mode}">${t}</button>`).join("")}</div>
        <div class="f"><header><label for="e-amt">${E.mode === "deposit" ? L("You deposit", "存入") : L("You withdraw", "取出")}</label><span>${E.mode === "deposit" ? L("Balance", "余额") : L("In the vault", "金库中")} <span id="e-bal">–</span></span></header><div><input id="e-amt" inputmode="decimal" autocomplete="off" placeholder="0.0" value="${esc(E.text)}"><button type="button" id="e-max">${L("Max", "最大")}</button><b>${sym()}</b></div></div>
        <dl class="kv"><dt>${L("Your deposit is now worth", "你的存款现值")}</dt><dd id="e-pos">–</dd></dl><dl class="kv" id="e-facts" style="margin-top:10px"></dl>
        <p class="small" style="margin-top:14px">${L("The rates are what depositors got in the past, after the vault's own fees. They change all the time and are not a promise. Cropwell takes no fee here.", "收益率是存款人过去的实际所得，已扣除金库自身费用，会不断变化，并非承诺。Cropwell 在此不收取任何费用。")}</p>
        <p class="hint" id="e-hint" role="status"></p><div class="acts"><button class="btn big" id="e-go" type="button"></button></div>
        ${sym() === "WETH" ? `<p class="small" style="margin-top:14px">${L("You can deposit ETH: the page turns it into WETH first, one for one. Withdrawals pay WETH.", "你可以存入 ETH：本页会先按 1:1 将其换成 WETH。取款时支付 WETH。")}</p><button class="plain" type="button" id="e-unwrap" hidden>${L("Turn my WETH into ETH", "将我的 WETH 换成 ETH")}</button>`
          : E.mode === "deposit" ? `<p class="small" style="margin-top:14px">${L(`No ${sym()} yet?`, `还没有 ${sym()}？`)} <a href="#mainnet">${L("Swap for it first", "先去兑换")}</a>. ${L("Keep a little ETH for the network cost.", "请留少量 ETH 支付网络费用。")}</p>` : ""}</section>
      <aside><section class="panel"><h3>${L("How you can lose money", "可能亏损的情况")}</h3>${list(RISK(v))}</section>
      <section class="panel"><h3>${L("What backs the loans now", "当前贷款的抵押品")}</h3><dl class="kv" id="e-back"></dl><p class="small" style="margin-top:14px"><a href="${page}" target="_blank" rel="noreferrer">${L("See this vault on Morpho", "在 Morpho 上查看该金库")}</a></p></section>
      <section class="panel"><h3>${L("Contracts", "合约")}</h3><dl class="kv"><dt>${L("Vault", "金库")}</dt><dd>${link(v.address, short(v.address))}</dd><dt>${sym()}</dt><dd>${link(n.tokens[sym()].address, short(n.tokens[sym()].address))}</dd></dl><p class="small" style="margin-top:14px">${L(`Cropwell is not connected with Morpho or ${v.by}. Vault figures come from Morpho's public service, which sees your internet address when this page asks for them. People in sanctioned places may not use Morpho.`, `Cropwell 与 Morpho 和 ${v.by} 没有关联。金库数据来自 Morpho 的公开服务，本页请求数据时该服务会看到你的网络地址。受制裁地区的用户不得使用 Morpho。`)}</p></section>
      <section class="panel"><h3>${L("Transactions", "交易状态")}</h3><div id="m-log"></div></section></aside></div>`;
    $("#m-wallet").onclick = R.choose; if ($("#e-unwrap")) $("#e-unwrap").onclick = unwrap;
    $("#e-amt").oninput = (e) => { E.text = e.target.value; S.note = ""; paint(); };
    $("#e-max").onclick = () => { const m = limit(); if (m == null) return; E.text = ethers.formatUnits(m, dec()); $("#e-amt").value = E.text; paint(); };
    root.querySelectorAll("[data-em]").forEach((b) => { b.onclick = () => { E.mode = b.dataset.em; E.text = ""; S.note = ""; CW.drawEarn(); }; });
    $("#e-go").onclick = () => S.me ? review() : R.choose();
    R.log(); facts(); paint(); sync(); stats();
  };
}
