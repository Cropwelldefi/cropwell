/* global ethers, CWMainnet, CWRoute, CWVerify */
// Bridge with real money between networks, through 0x's contracts and Relay. Cropwell holds nothing.
{
  const CW = window.CW, { L } = CW, C = CWMainnet, R = CW.real, { S, esc, short } = R, $ = (s) => document.querySelector(s), root = $("#mainnet"), NETS = C.bridge.nets, FEE = C.bridge.fee.bps / 100;
  // chain and from: what is sent. dest and to: what arrives. sol: the Solana address the user entered, and what was found there.
  const B = { chain: S.chain, dest: null, from: null, to: null, text: "", price: null, turn: 0, early: false, sol: "", found: null };
  // Networks as the menu lists them. Numeric keys would come in their own order.
  const ORDER = ["8453", "4663", "1", "56", "999999999991", "42161", "10", "137", "43114", "59144", "130", "57073", "480"].filter((k) => NETS[k]), first = (id) => CWRoute.coin(NETS[id]);
  // Keeps the choice valid after any change.
  function settle() {
    if (!NETS[B.chain] || NETS[B.chain].solana) B.chain = "8453";
    if (!NETS[B.dest] || B.dest === B.chain) B.dest = B.chain === "8453" ? "4663" : "8453";
    if (!NETS[B.chain].tokens[B.from]) B.from = first(B.chain);
    if (!NETS[B.dest].tokens[B.to]) B.to = CWRoute.match(C, B.chain, B.from, B.dest);
  }
  settle();
  const plan = () => CWRoute.plan(C, B), here = () => plan().here, there = () => plan().there, coinHere = () => first(B.chain), loc = () => CW.lang === "zh" ? "zh-CN" : "en-US";
  const show = (x, t, sym, digits = 6) => { const n = Number(ethers.formatUnits(x, t.dec)); return (n && n < 1 ? n.toLocaleString(loc(), { maximumSignificantDigits: digits }) : n.toLocaleString(loc(), { maximumFractionDigits: digits })) + " " + sym; };
  const pays = (x, d) => show(x, plan().sell, B.from, d), gets = (x, d) => show(x, plan().buy, B.to, d), pct = (n) => n.toLocaleString(loc(), { maximumFractionDigits: 2 }) + "%", cost = (q, a) => CWRoute.costPct(a, BigInt(q.buyAmount), plan().sell, plan().buy, q.usd);
  const amount = () => { const t = B.text.trim().replace(",", "."), d = plan().sell.dec; if (!/^\d*\.?\d*$/.test(t) || !/\d/.test(t) || (t.split(".")[1] || "").length > d) return null; const x = ethers.parseUnits(t.replace(/\.$/, "") || "0", d); return x > 0n ? x : null; };
  // Leaves a little of the network's coin for the network cost.
  const spendable = () => { const b = S.bal[B.from]; if (b == null) return null; const keep = B.from === coinHere() ? ethers.parseEther(here().keep) : 0n; return b > keep ? b - keep : 0n; };
  const dear = () => L(`Fees and network costs would take more than ${C.bridge.maxCostPct}% of this amount. Try a larger one.`, `费用和网络成本将超过该金额的 ${C.bridge.maxCostPct}%，请尝试更大的数量。`);

  const ask = () => ({ chain: B.chain, from: B.from, dest: B.dest, to: B.to });

  /* ---------- the address on Solana ---------- */
  // Looks at the address first: money sent to a token's or a program's address is lost.
  async function look(text) {
    const address = text.trim(); if (address === B.sol && B.found) return;
    B.sol = address; B.found = null; if (!address) return paint();
    if (!CWRoute.isSolana(address)) { B.found = "bad"; return paint(); }
    B.found = "busy"; paint(); let found;
    try { found = (await api({ kind: "bridge-account", address })).account; } catch { found = "error"; }
    if (B.sol === address) { B.found = found; paint(); }
  }
  const solanaWallets = () => [window.phantom?.solana, window.solflare, window.okxwallet?.solana, window.bitkeep?.solana, window.backpack, window.solana].filter((w) => w?.connect);
  // Only reads the address. Nothing is signed.
  async function fromWallet() {
    const w = solanaWallets()[0]; if (!w) return;
    try { const x = await w.connect(), key = String(x?.publicKey || w.publicKey || ""); $("#b-sol").value = key; await look(key); } catch (e) { S.note = R.explain(e); paint(); }
  }
  const solReady = () => !there().solana || B.found === "wallet" || B.found === "new";
  const FOUND = () => ({
    busy: L("Looking this address up on Solana…", "正在 Solana 上查询该地址…"), wallet: L("This is a wallet address in use on Solana.", "这是 Solana 上正在使用的钱包地址。"),
    new: L("Nothing is at this address yet. That is normal for a new wallet, but it can also mean a typing mistake. Compare it with your wallet, character by character.", "该地址尚无任何记录。新钱包属于正常情况，但也可能是输入错误。请与钱包中的地址逐字核对。"),
    other: L("This is not a wallet address. It belongs to a token or a program, and money sent there would be lost.", "这不是钱包地址，而是代币或程序的地址，发送到此处的资金将会丢失。"),
    bad: L("This is not a valid Solana wallet address.", "这不是有效的 Solana 钱包地址。"), error: L("The address could not be looked up. Try again shortly.", "无法查询该地址，请稍后重试。"),
  });

  const SAY = () => ({
    not_ready: L("The bridge is not open yet.", "跨链桥尚未开放。"), busy: L("Too many requests. Wait a minute and try again.", "请求过多，请一分钟后再试。"),
    no_liquidity: L("The bridge cannot take this amount right now. Try another amount.", "跨链桥目前无法处理该数量，请换一个数量。"), refused: L("The bridge could not price this amount. Try a larger one.", "跨链桥无法为该数量报价，请尝试更大的数量。"),
    upstream: L("The bridge service did not answer. Try again shortly.", "跨链服务没有响应，请稍后重试。"),
  });
  const explain = (e) => e?.api ? SAY()[e.api] || SAY().upstream : e?.why === "too expensive" ? dear() : R.explain(e);
  async function api(params) {
    let x; try { x = await (await fetch("/api/swap?" + new URLSearchParams(params), { cache: "no-store" })).json(); } catch { x = { error: "upstream" }; }
    if (x.error) throw Object.assign(new Error(x.error), { api: x.error }); return x;
  }

  let timer;
  function reprice() {
    clearTimeout(timer); const turn = ++B.turn, a = amount(); B.price = null; S.note = ""; B.early = !!a && !S.ready;
    if (S.ready && a) timer = setTimeout(async () => {
      try { const p = await api({ kind: "bridge-price", ...ask(), amount: a }); if (turn === B.turn) { B.price = p; if (CWRoute.costPct(a, BigInt(p.minBuyAmount), plan().sell, plan().buy, p.usd) > C.bridge.maxCostPct) { B.price = null; S.note = dear(); } } }
      catch (e) { if (turn === B.turn) S.note = explain(e); }
      if (turn === B.turn) paint();
    }, 700);
    paint();
  }

  /* ---------- review and send ---------- */
  // Fetches a firm quote and refuses it unless the calldata does what the screen says.
  async function firm(a) {
    const sol = there().solana ? B.sol : null, q = await api({ kind: "bridge-quote", ...ask(), amount: a, taker: S.me, ...(sol && { recipient: sol }) }), x = CWRoute.checkRoute({ ethers, config: C, want: { ...ask(), amount: a, taker: S.me }, quote: q });
    const real = (settler, feature) => CWVerify.isGenuine({ ethers, config: C, provider: S.signer.provider, settler, feature });
    if (!await real(x.settler, CWRoute.FEATURE) || (x.swapper && !await real(x.swapper))) throw new Error(L("Quote refused: 0x's registry does not list this contract as genuine.", "已拒绝报价：0x 注册表未将该合约列为正版。"));
    return { ...x, q, a, sol, at: Date.now() };
  }
  const token = () => new ethers.Contract(plan().sell.address, ["function allowance(address,address) view returns (uint256)", "function approve(address,uint256) returns (bool)"], S.signer);
  async function review(moved) {
    const a = amount(); if (S.busy || !a || !solReady()) return;
    S.busy = true; S.note = ""; paint();
    try {
      await R.attach(); await R.balances();
      if (!CWRoute.ordinary(await S.signer.provider.getCode(S.me))) throw new Error(L("This wallet is a smart contract. It may not exist at the same address on another network, so money could be lost. Use an ordinary wallet account for the bridge.", "此钱包是智能合约，在其他网络的相同地址上可能并不存在，资金可能丢失。请使用普通钱包账户跨链。"));
      if (a > S.bal[B.from]) throw new Error(L("That is more than your balance.", "超过你的余额。"));
      const f = await firm(a), left = B.from === coinHere() ? a : await token().allowance(S.me, C.allowanceHolder), need = left < a ? left > 0n && plan().sell.reset ? 2 : 1 : 0;
      S.busy = false; paint(); sheet(f, need, moved);
    } catch (e) { S.busy = false; S.note = explain(e); paint(); $("#b-hint")?.scrollIntoView({ block: "center" }); }
  }
  const zeroEx = (q) => q.fees.zeroExFee ? pays(BigInt(q.fees.zeroExFee.amount)) : L("none", "无");
  const rows = (q, a) => `<dt>${L("Cost in total, both fees and the bridge", "总成本，含两项费用和跨链成本")}</dt><dd>${L("about ", "约 ")}${pct(Math.max(0, cost(q, a)))}</dd><dt>${L(`Cropwell fee (${FEE}%), to the project owner`, `Cropwell 费用 (${FEE}%)，归项目方`)}</dt><dd>${pays(a * BigInt(C.bridge.fee.bps) / 10000n)}</dd><dt>${L("0x fee, to 0x", "0x 费用，归 0x")}</dt><dd>${zeroEx(q)}</dd>`;
  function sheet(f, need, moved) {
    const box = $("#pick"), n = here(), net = f.q.totalNetworkFee ? Number(ethers.formatEther(f.q.totalNetworkFee)).toLocaleString(loc(), { maximumSignificantDigits: 3 }) + " " + coinHere() : L("shown in your wallet", "见钱包");
    box.innerHTML = `<h3>${L("Check this transfer", "核对跨链转账")}</h3>${moved ? `<p class="note">${L("The price changed. These are the new numbers.", "价格已变动，以下为最新数字。")}</p>` : ""}
      <dl class="kv"><dt>${L("You send", "发送")}</dt><dd>${pays(f.a, 18)}<br>${n.name}</dd><dt>${L("You receive about", "约可收到")}</dt><dd>${gets(f.out, 8)}<br>${there().name}</dd><dt>${L("Minimum quoted", "报价最低数量")}</dt><dd>${gets(f.min, 8)}</dd>${rows(f.q, f.a)}<dt>${L("Network cost, estimated", "网络费用（估算）")}</dt><dd>${net}</dd></dl>
      ${f.sol ? `<p class="note"><b>${L("Arrives at this Solana address", "到达此 Solana 地址")}</b><br><span id="b-to" style="overflow-wrap:anywhere;font-family:monospace;font-size:16px">${esc(f.sol)}</span>${B.found === "new" ? `<br>${FOUND().new}` : ""}</p>
      <label class="tick"><input type="checkbox" id="b-sure"> ${L("I compared this address with my own Solana wallet. If it is wrong, the money is lost and nobody can get it back.", "我已与自己的 Solana 钱包核对该地址。如果地址有误，资金将丢失且无人能够找回。")}</label>`
      : `<p class="small" style="margin-top:12px">${L(`Sent to and received by the same address, yours:`, "发送与接收为同一地址，即你的地址：")} <b style="overflow-wrap:anywhere">${S.me}</b></p>`}
      <p class="small" style="margin-top:12px">${L("The Cropwell fee goes to", "Cropwell 费用收款地址")} <a href="${n.scan}/address/${C.fee.recipient}" target="_blank" rel="noreferrer" style="overflow-wrap:anywhere">${C.fee.recipient}</a>.</p>
      <p class="note">${L("This cannot be undone. Relay, a separate company, pays you on the other network. If it fails, Relay sends back what reached it, minus the network cost. The Cropwell and 0x fees are not returned.", "此操作不可撤销。另一家公司 Relay 会在另一网络上向你付款。如果失败，Relay 会退回其收到的金额并扣除网络费用，Cropwell 和 0x 的费用不予退还。")}${f.swapper ? " " + L(`0x first swaps your ${B.from} into a dollar coin on ${n.name}, so a refund would come in that coin.`, `0x 会先在 ${n.name} 上把你的 ${B.from} 兑换为美元代币，因此退款将以该代币支付。`) : ""}</p>
      ${need ? `<p class="small" style="margin-top:12px">${L(`${need === 2 ? "Your wallet will ask three times: to clear an old permission," : "Your wallet will ask twice: first"} to let 0x use exactly ${pays(f.a, 18)}, then to send.`, `${need === 2 ? "钱包会请求三次：先清除旧授权，再" : "钱包会请求两次：先"}授权 0x 使用 ${pays(f.a, 18)}（仅此数量），然后发送。`)}</p>` : ""}
      <button class="btn" data-ok>${need ? L("Approve and bridge real funds", "授权并跨链真实资金") : L("Bridge real funds", "跨链真实资金")}</button><button class="btn ghost" data-x>${L("Cancel", "取消")}</button>`;
    box.querySelector("[data-x]").onclick = () => box.close(); box.querySelector("[data-ok]").onclick = () => { box.close(); run(f, need); };
    const sure = box.querySelector("#b-sure"), ok = box.querySelector("[data-ok]"); if (sure) { ok.disabled = true; sure.onchange = () => { ok.disabled = !sure.checked; }; }
    if (!box.open) box.showModal();
  }
  async function run(f, need) {
    if (S.busy) return;
    S.busy = true; S.note = ""; paint(); let moved = false;
    try {
      const who = S.me; await R.attach(); if (S.me !== who) throw new Error(L("The wallet account changed. Start again.", "钱包账户已更改，请重新开始。"));
      if (need === 2) await R.track(L(`Clear the old permission for ${B.from}`, `清除 ${B.from} 的旧授权`), () => token().approve(C.allowanceHolder, 0n));
      if (need) await R.track(L(`Allow ${pays(f.a, 18)}`, `授权 ${pays(f.a, 18)}`), () => token().approve(C.allowanceHolder, f.a));
      // A quote is only good for moments. A worse one goes back on screen instead of into the wallet.
      if (need || Date.now() - f.at > 20000) { const g = await firm(f.a); if (g.min < f.min) moved = true; else f = g; }
      if (!moved) {
        const t = f.q.transaction, tx = { to: t.to, data: t.data, value: BigInt(t.value || 0) }, id = B.chain, dest = B.dest, name = L(`Arrival on ${there().name}, about ${gets(f.out)}`, `到达 ${there().name}，约 ${gets(f.out)}`);
        let hash;
        await R.track(L(`Send ${pays(f.a)} from ${here().name}`, `从 ${here().name} 发送 ${pays(f.a)}`), async () => { const s = await S.signer.sendTransaction({ ...tx, gasLimit: await S.signer.estimateGas(tx) * 12n / 10n }); hash = s.hash; return s; });
        follow(R.note(name, L("On its way", "正在途中")), id, dest, hash, f.q.quoteId);
        B.text = ""; B.price = null;
      }
    } catch (e) { S.note = explain(e); }
    S.busy = false;
    try { await R.balances(); } catch { /* the old balances stay on screen; the list shows the outcome */ }
    if (moved) { paint(); return review(true); }
    R.draw();
  }
  // Watches the other side. The transfer does not depend on this page staying open.
  async function follow(x, chain, dest, hash, id) {
    x.chain = dest;
    const end = (state, text) => { x.state = state; x.text = text; R.log(); };
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, i < 10 ? 4000 : 15000));
      let s; try { s = await api({ kind: "bridge-status", chain, hash, id }); } catch { continue; }
      if (s.state === "done") { if (s.hash) x.hash = s.hash; return end("ok", L("Arrived", "已到达")); }
      if (s.state === "refunded") return end("bad", L("It failed. Relay sent the money back on the first network, minus costs.", "转账失败，Relay 已在原网络退回资金（扣除费用）。"));
      if (s.state === "failed") return end("bad", L("It failed before the money left your network.", "转账在资金离开你的网络之前失败。"));
      if (s.state === "stuck") return end("bad", L(`It failed and was not sent back. Ask 0x support and give them this number: ${id}`, `转账失败且未退回。请联系 0x 支持并提供此编号：${id}`));
      if (s.state === "refunding") { x.text = L("It failed. The refund is on its way.", "转账失败，正在退款。"); R.log(); }
    }
    end("bad", L(`Not confirmed yet. Look up your address on relay.link, or ask 0x support about ${id}`, `尚未确认。请在 relay.link 查询你的地址，或向 0x 支持提供编号 ${id}`));
  }

  /* ---------- screen ---------- */
  function paint() {
    if (!$("#b-go")) return;
    const a = amount(), max = spendable(), p = B.price, over = a && max != null && a > max;
    $("#b-bal").textContent = S.bal[B.from] == null ? "–" : pays(S.bal[B.from]); $("#b-got").textContent = p ? gets(BigInt(p.buyAmount), 8).split(" ")[0] : "–";
    $("#b-info").innerHTML = p && a ? `${rows(p, a)}<dt>${L("Expected time", "预计时间")}</dt><dd>${p.seconds == null ? "–" : p.seconds < 60 ? L("under a minute", "不到一分钟") : L(`about ${Math.ceil(p.seconds / 60)} minutes`, `约 ${Math.ceil(p.seconds / 60)} 分钟`)}</dd>` : `<dt>${L("Cropwell fee, to the project owner", "Cropwell 费用，归项目方")}</dt><dd>${FEE}%</dd><dt>${L("0x fee, to 0x", "0x 费用，归 0x")}</dt><dd>0.15%</dd><dt>${L("Relay's cost for the bridge", "Relay 的跨链成本")}</dt><dd>${L("depends on the amount", "视数量而定")}</dd>`;
    $("#b-hint").textContent = S.note || (B.text && !a ? L("Enter a number above zero.", "请输入大于零的数字。") : over ? (B.from === coinHere() ? L(`More than your balance, after keeping a little ${B.from} for the network cost.`, "扣除少量网络费用后，超过你的余额。") : L("That is more than your balance.", "超过你的余额。")) : "");
    const go = $("#b-go"); go.textContent = !S.ready ? L("Not open yet", "尚未开放") : !S.me ? L("Connect wallet", "连接钱包") : S.busy ? L("Working…", "处理中…") : L("Review transfer", "核对转账"); go.disabled = !S.ready || S.busy || (!!S.me && (!a || over || !p || !solReady()));
    if ($("#b-found")) { $("#b-found").textContent = FOUND()[B.found] || ""; $("#b-found").className = "hint" + (B.found === "wallet" ? " good" : ""); }
    root.querySelectorAll("select,input,.flip,#b-max,#b-mine,#m-wallet").forEach((x) => { x.disabled = S.busy || (x.id === "b-flip" && there().solana); });
  }
  CW.drawBridge = () => {
    settle(); R.over({ ...NETS[B.chain], id: B.chain, coin: coinHere() });
    const p = plan(), n = p.here, d = p.there, opts = (list, sel) => list.map(([k, t]) => `<option value="${k}"${k === sel ? " selected" : ""}>${t}</option>`).join(""), link = (a, c = n) => `<a href="${c.scan}/address/${a}" target="_blank" rel="noreferrer">${short(a)}</a>`;
    const nets = (list, sel) => opts(list.map((k) => [k, NETS[k].name]), sel), coins = (x, sel) => opts(Object.keys(x.tokens).map((k) => [k, k]), sel);
    root.innerHTML = `<div class="bar"><h1 class="h2">${L("Bridge on mainnet", "主网跨链桥")}</h1><div class="ctl"><button class="btn" id="m-wallet" type="button">${S.me ? short(S.me) : L("Connect wallet", "连接钱包")}</button></div></div>
      <p class="note" style="margin:0 0 18px;max-width:none">${L("This page uses real money. A transfer cannot be undone, and you can lose money. Try a small amount first.", "此页面使用真实资金。转账不可撤销，你可能会亏损。请先用小额尝试。")}</p>
      <div class="cols"><section class="panel"><h2>${n.name} → ${d.name}</h2>
        <div class="f"><header><label for="b-chain">${L("From network", "来源网络")}</label></header><div class="pick"><select id="b-chain">${nets(ORDER.filter((k) => !NETS[k].solana), B.chain)}</select></div></div>
        <div class="f"><header><label for="b-amt">${L("You send", "发送")}</label><span>${L("Balance", "余额")} <span id="b-bal">–</span></span></header><div><input id="b-amt" inputmode="decimal" autocomplete="off" placeholder="0.0" value="${esc(B.text)}"><button type="button" id="b-max">${L("Max", "最大")}</button><select id="b-from" aria-label="${L("Asset to send", "发送资产")}">${coins(n, B.from)}</select></div></div>
        <button class="flip" id="b-flip" type="button" aria-label="${L("Switch direction", "切换方向")}">⇅</button>
        <div class="f"><header><label for="b-dest">${L("To network", "目标网络")}</label></header><div class="pick"><select id="b-dest">${nets(ORDER.filter((k) => k !== B.chain), B.dest)}</select></div></div>
        <div class="f"><header><span>${L("You receive about", "约可收到")}</span></header><div><output id="b-got">–</output><select id="b-to-coin" aria-label="${L("Asset to receive", "接收资产")}">${coins(d, B.to)}</select></div></div>
        ${d.solana ? `<div class="f"><header><label for="b-sol">${L("Your Solana address", "你的 Solana 地址")}</label></header><div><input id="b-sol" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${L("Paste it from your Solana wallet", "从 Solana 钱包粘贴")}" value="${esc(B.sol)}" style="font-size:15px"></div></div>
        <p class="hint" id="b-found" role="status"></p>${solanaWallets().length ? `<button class="btn ghost" id="b-mine" type="button">${L("Use the address of my Solana wallet", "使用我的 Solana 钱包地址")}</button>` : ""}
        <p class="small" style="margin-top:8px">${L("Use a wallet that you control. An exchange's deposit address may not credit you.", "请使用你自己控制的钱包。交易所的充值地址可能不会入账。")}</p>` : ""}
        ${B.from !== B.to || p.sell.name !== p.buy.name ? `<p class="small" style="margin-top:14px">${L(`You send ${B.from} (${p.sell.name}) and receive ${B.to} (${p.buy.name}).`, `你发送 ${B.from}（${p.sell.name}），收到 ${B.to}（${p.buy.name}）。`)}</p>` : ""}
        <dl class="kv" id="b-info"></dl><p class="hint" id="b-hint" role="status"></p><div class="acts"><button class="btn big" id="b-go" type="button"></button></div>
        <p class="small" style="margin-top:14px">${d.solana ? L("Money can go to Solana from here, not yet from Solana.", "目前只能从这里转入 Solana，暂不支持从 Solana 转出。") : L(`The money arrives at the same address, on ${d.name}.`, `资金会到达 ${d.name} 上的同一地址。`)} ${B.to === first(B.dest) ? "" : L(`You need a little ${first(B.dest)} there to use it afterwards.`, `之后使用时，你需要在该网络上有少量 ${first(B.dest)}。`)}</p></section>
      <aside><section class="panel"><h3>${L("How it works", "工作原理")}</h3><ul class="risk"><li>${L("0x's contract takes the fees and hands the rest to Relay's deposit contract, in your name.", "0x 的合约扣除费用，并以你的名义把其余资金存入 Relay 的存款合约。")}</li><li>${L("Relay then pays you from its own money on the other network.", "随后 Relay 用自有资金在另一网络上向你付款。")}</li></ul></section>
      <section class="panel"><h3>${L("How you can lose money", "可能亏损的情况")}</h3><ul class="risk"><li>${L("You depend on Relay to pay out or refund. No contract forces it to at the moment you send.", "你依赖 Relay 付款或退款，在你发送时并没有合约强制其履行。")}</li><li>${L("What your wallet shows does not include the receiving address and amount on the other network. This site asks for your own address, or on Solana for the one you entered.", "钱包中不会显示另一网络上的收款地址和数量。本网站请求付款到你自己的地址，或你输入的 Solana 地址。")}</li><li>${L("If a transfer fails and is refunded, the Cropwell and 0x fees are not returned.", "如果转账失败并退款，Cropwell 和 0x 的费用不予退还。")}</li><li>${L("0x, Relay and both networks can have bugs or stop. Zellic reviewed Relay's deposit contract in November 2025. An audit lowers the risk and does not remove it.", "0x、Relay 和两个网络都可能出现漏洞或停止运行。Zellic 于 2025 年 11 月审查了 Relay 的存款合约。审计可以降低风险，但不能消除。")}</li></ul></section>
      <section class="panel"><h3>${L("Contracts", "合约")}</h3><dl class="kv"><dt>${L("Relay's deposit contract", "Relay 存款合约")}</dt><dd>${link(CWRoute.depository(C, n))}</dd><dt>${L("0x, the only one you approve", "0x，唯一需要授权的合约")}</dt><dd>${link(C.allowanceHolder)}</dd></dl><p class="small" style="margin-top:14px">${L("Cropwell is not connected with 0x or Relay. Both receive your amount and wallet address.", "Cropwell 与 0x 和 Relay 没有关联。两者都会收到你的数量和钱包地址。")}</p></section>
      <section class="panel"><h3>${L("Transactions", "交易状态")}</h3><div id="m-log"></div></section></aside></div>`;
    $("#m-wallet").onclick = R.choose; $("#b-amt").oninput = (e) => { B.text = e.target.value; reprice(); };
    $("#b-max").onclick = () => { const m = spendable(); if (m == null) return; B.text = ethers.formatUnits(m, plan().sell.dec); $("#b-amt").value = B.text; reprice(); };
    const set = (change) => { Object.assign(B, change); settle(); reprice(); CW.drawBridge(); };
    $("#b-chain").onchange = (e) => set({ chain: e.target.value, from: null, to: null, text: "" });
    $("#b-from").onchange = (e) => set({ from: e.target.value, to: null, text: "" });
    $("#b-dest").onchange = (e) => set({ dest: e.target.value, to: null });
    $("#b-to-coin").onchange = (e) => set({ to: e.target.value });
    $("#b-flip").onclick = () => set({ chain: B.dest, dest: B.chain, from: B.to, to: B.from, text: "" });
    if ($("#b-sol")) $("#b-sol").oninput = (e) => look(e.target.value);
    if ($("#b-mine")) $("#b-mine").onclick = fromWallet;
    $("#b-go").onclick = () => S.me ? review() : R.choose();
    R.log(); paint();
    // An amount typed before the service had answered gets its price now.
    if (B.early && S.ready) reprice();
  };
}
