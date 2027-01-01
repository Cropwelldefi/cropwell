/* global ethers, CWMainnet, CWVerify, CWPhone, CWToken */
// Real-money swaps on Robinhood Chain and Base, routed by 0x. No Cropwell contract is involved:
// the user's wallet talks to 0x's contracts, and every quote is checked here before it can be signed.
{
  const CW = window.CW, { L, store } = CW, C = CWMainnet, $ = (s) => document.querySelector(s), root = $("#mainnet");
  const esc = (s) => String(s).replace(/[&<>"']/g, (m) => "&#" + m.charCodeAt(0) + ";"), same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const loc = () => CW.lang === "zh" ? "zh-CN" : "en-US", FEE = C.fee.bps / 100, short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
  const S = { chain: C.chains[store.get("cw-main")] ? store.get("cw-main") : "8453", from: "ETH", to: null, slip: 50, text: "", ready: null, wallet: null, me: null, signer: null, bal: {}, price: null, note: "", busy: false, log: [], ask: 0, over: null };
  // Tokens this visitor pasted, kept in this browser per network. A pasted token's key is its address; a listed one's is its symbol.
  const T = CWToken, mine = {}, scans = {};
  try { for (const [id, list] of Object.entries(JSON.parse(store.get("cw-tokens") || "{}"))) if (C.chains[id]) mine[id] = Object.fromEntries(list.filter((t) => T.isAddress(t.address) && !T.listed(C.chains[id], t.address) && Number.isInteger(t.dec) && t.dec >= 0 && t.dec <= 36).slice(0, 20).map((t) => [t.address.toLowerCase(), { address: t.address.toLowerCase(), dec: t.dec, sym: T.clean(t.sym, 16), name: T.clean(t.name, 40) }])); } catch { /* unreadable: start empty */ }
  const own = () => mine[S.chain] ||= {}, keep = () => store.set("cw-tokens", JSON.stringify(Object.fromEntries(Object.entries(mine).map(([id, m]) => [id, Object.values(m)]))));
  const chain = () => C.chains[S.chain], tok = (s) => T.isAddress(s) ? own()[s] : chain().tokens[s], pairOk = (a, b) => T.pairOk(C, a, b), other = () => Object.keys(chain().tokens).find((k) => pairOk(S.from, k));
  const pasted = () => [S.from, S.to].find(T.isAddress), nm = (k) => T.isAddress(k) ? `${tok(k).sym || "?"} (${short(ethers.getAddress(k))})` : k;
  S.to = other();
  // A link can fill in the form. It is used once, and the trade still goes through every check below.
  const linked = CWLink.read(new URLSearchParams(location.search).get("trade"), C);
  if (linked) Object.assign(S, { chain: linked.chain, from: linked.from, to: linked.to, text: linked.amount, linked: true });
  if (location.search) history.replaceState(null, "", location.pathname + location.hash);

  const show = (x, sym, digits = 6) => {
    const n = Number(ethers.formatUnits(x, tok(sym).dec));
    return (n && n < 1 ? n.toLocaleString(loc(), { maximumSignificantDigits: digits }) : n.toLocaleString(loc(), { maximumFractionDigits: digits })) + " " + nm(sym);
  };
  const amount = () => { const t = S.text.trim().replace(",", "."), d = tok(S.from).dec; if (!/^\d*\.?\d*$/.test(t) || !/\d/.test(t) || (t.split(".")[1] || "").length > d) return null; const x = ethers.parseUnits(t.replace(/\.$/, "") || "0", d); return x > 0n ? x : null; };
  // Leaves a little ETH for the network cost.
  const spendable = () => { const b = S.bal[S.from]; if (b == null) return null; const keep = S.from === "ETH" ? 5n * 10n ** 14n : 0n; return b > keep ? b - keep : 0n; };

  const SAY = () => ({
    not_ready: L("Mainnet swaps are not open yet.", "主网兑换尚未开放。"), busy: L("Too many requests. Wait a minute and try again.", "请求过多，请一分钟后再试。"),
    no_liquidity: pasted() ? L("0x has no route for this token at this amount. Very new tokens, or ones in pools 0x does not support, cannot be swapped here yet.", "0x 没有该代币在此数量下的路径。很新的代币，或位于 0x 不支持的资金池中的代币，暂时无法在此兑换。") : L("No route was found for this trade. Try another amount or token.", "未找到该交易的路径，请换一个数量或代币。"), refused: L("0x could not price this trade. Try a larger amount.", "0x 无法为该交易报价，请尝试更大的数量。"),
    upstream: L("The price service did not answer. Try again shortly.", "报价服务没有响应，请稍后重试。"),
  });
  const LOOKALIKE = (t) => /^c+w+e+l+$/i.test(t.sym) ? L("It is named CWELL. Only the address on this site's home page is official.", "它名为 CWELL。只有本站首页显示的地址才是官方地址。") : [chain().tokens, chain().lp?.tokens || {}].some((x) => Object.keys(x).some((k) => same(k, t.sym) && !same(x[k].address, t.address))) ? L(`It is named ${t.sym} but is not the ${t.sym} listed here. This is a common trick.`, `它名为 ${t.sym}，但并非此处列出的 ${t.sym}。这是常见的骗局。`) : "";
  // All warnings about a pasted token. The taxes come from the scan, or from 0x when a price is on screen.
  function warnings(k, p) {
    const x = scans[S.chain + k], s = x?.scan, most = (a, b) => a == null ? b : b == null ? a : Math.max(a, b);
    return signsOf(tok(k), x, most(s?.buyTax, k === S.to ? p?.tax?.to : null), most(s?.sellTax, k === S.from ? p?.tax?.from : null));
  }
  // The same for the Liquidity page, which has its own list of pasted tokens. x is the answer of lookUp.
  function signsOf(t, x, buy = x?.scan?.buyTax, sell = x?.scan?.sellTax) {
    const s = x?.scan, out = [], look = LOOKALIKE(t), say = T.signs(L); if (look) out.push([look, "bad"]);
    for (const [n, en, zh] of [[buy, "buy", "买入"], [sell, "sell", "卖出"]]) if (n) out.push([L(`It takes a ${n / 100}% tax when you ${en}. That is not Cropwell's fee.`, `${zh}时会收取 ${n / 100}% 的税，这不是 Cropwell 的费用。`), n > 1000 ? "bad" : "warn"]);
    for (const f of s?.flags || []) out.push([say[f], T.level(f)]);
    if (x && !x.busy && !s) out.push([L("The risk scan has no answer for this token, so nothing is known about it.", "风险扫描没有该代币的结果，因此其风险未知。"), "warn"]);
    return out.sort((a, b) => (a[1] === "warn") - (b[1] === "warn"));
  }
  const warnList = (list) => list.length ? `<ul class="signs">${list.map(([text, l]) => `<li class="${l}">${esc(text)}</li>`).join("")}</ul>` : "";
  const explain = (e) => {
    if ([e?.code, e?.info?.error?.code].some((c) => c === 4001 || c === "ACTION_REJECTED")) return L("Cancelled in the wallet. Nothing was sent.", "已在钱包中取消，未发送任何交易。");
    if (e?.code === "INSUFFICIENT_FUNDS") return L(`Not enough ${S.over?.coin || "ETH"} for this and the network cost.`, `${S.over?.coin || "ETH"} 不足以支付金额和网络费用。`);
    if (e?.code === "CALL_EXCEPTION") return L("The network says this transaction would fail, or it failed. If it was sent, only the network cost was spent. Before trying again, set the network fee in your wallet to its normal level: some routes pay less when the priority fee is high.", "网络提示该交易会失败或已失败。如已发送，只损失网络费用。重试前，请将钱包中的网络费用设为正常水平：优先费过高时，某些路径的兑换结果会变差。");
    return SAY()[e?.api] || e?.shortMessage || e?.message || L("Something went wrong.", "发生错误。");
  };

  async function api(params) {
    let x; try { x = await (await fetch("/api/swap?" + new URLSearchParams(params), { cache: "no-store" })).json(); } catch { throw Object.assign(new Error("api"), { api: "upstream" }); }
    if (x.error) throw Object.assign(new Error(x.error), { api: SAY()[x.error] ? x.error : "upstream" });
    return x;
  }
  const ask = (kind, a, taker, from = S.from, to = S.to) => api({ kind, chain: S.chain, from, to, amount: a, slip: S.slip, ...(taker && { taker }) });

  /* ---------- pasted tokens ---------- */
  const lookUp = async (address) => { let x; try { x = await (await fetch("/api/swap?" + new URLSearchParams({ kind: "token", chain: S.chain, address }), { cache: "no-store" })).json(); } catch { x = { error: "upstream" }; } return x; };
  // Fetches the scan again on each visit, because a token's risks change.
  function rescan() {
    const k = pasted(), id = S.chain + k; if (!k || scans[id]) return;
    scans[id] = { busy: true }; lookUp(k).then((x) => { scans[id] = x.error ? { scan: null } : x; paint(); });
  }
  async function add(text) {
    const id = S.chain, say = (m) => { S.pasteNote = m; draw(); }; let at; S.paste = text;
    try { at = ethers.getAddress(text.trim()); } catch { return say(L("That is not a contract address. It starts with 0x and has 42 characters.", "这不是合约地址。合约地址以 0x 开头，共 42 个字符。")); }
    const known = T.listed(chain(), at), k = known || at.toLowerCase();
    if (!known) {
      say(L("Reading the token…", "正在读取代币…")); const x = await lookUp(k); if (id !== S.chain) return;
      if (x.error) return say(x.error === "not_token" ? L(`There is no token at this address on ${chain().name}. Check the network.`, `${chain().name} 上该地址没有代币，请检查网络。`) : L("The token could not be read. Try again shortly.", "无法读取该代币，请稍后重试。"));
      own()[k] = { address: k, dec: x.decimals, sym: x.symbol, name: x.name }; scans[id + k] = x;
      const all = Object.keys(own()); if (all.length > 20) delete own()[all.find((a) => a !== k)]; keep();
    }
    S.paste = ""; S.pasteNote = ""; S.linked = false; S.to = k; if (!pairOk(S.from, k)) S.from = Object.keys(chain().tokens).find((x) => pairOk(x, k)); S.text = ""; S.price = null; reprice(); draw();
    if (S.me) try { await balances(); paint(); } catch (e) { S.note = explain(e); paint(); }
  }
  function forget(k) { delete own()[k]; delete S.bal[k]; keep(); if (S.from === k) S.from = pairOk("ETH", S.to) ? "ETH" : other(); if (S.to === k) S.to = other(); S.text = ""; reprice(); draw(); }

  /* ---------- wallet ---------- */
  const wallets = new Map();
  addEventListener("eip6963:announceProvider", (e) => { const { info, provider } = e.detail || {}; if (info?.uuid) wallets.set(info.uuid, { name: info.name, provider }); });
  dispatchEvent(new Event("eip6963:requestProvider"));
  const drop = () => { S.wallet = S.me = S.signer = null; S.bal = {}; };

  // The bridge and launch pages also use networks that the other pages do not have. S.over is then that network, with its id and coin.
  const netId = () => S.over ? S.over.id : S.chain;
  async function attach() {
    const id = Number(netId()), n = S.over || chain(), coin = S.over?.coin || "ETH", w = S.wallet.provider, hex = "0x" + id.toString(16), at = async () => Number(await w.request({ method: "eth_chainId" }));
    if (await at() !== id) {
      try { await w.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] }); }
      catch (e) {
        if (e.code !== 4902 && e?.data?.originalError?.code !== 4902) throw e;
        await w.request({ method: "wallet_addEthereumChain", params: [{ chainId: hex, chainName: n.name, nativeCurrency: { name: n.tokens[coin].name, symbol: coin, decimals: 18 }, rpcUrls: [n.rpc], blockExplorerUrls: [n.scan] }] });
      }
      // Some wallet apps answer before the switch is finished.
      for (let i = 0; i < 10 && await at() !== id; i++) await new Promise((r) => setTimeout(r, 300));
      if (await at() !== id) throw new Error(L("The wallet is still on another network.", "钱包仍在其他网络上。"));
    }
    S.signer = await new ethers.BrowserProvider(w, id).getSigner(); S.me = await S.signer.getAddress();
  }
  const erc = (sym) => new ethers.Contract((S.over ? S.over.tokens[sym] : tok(sym)).address, ["function balanceOf(address) view returns (uint256)", "function decimals() view returns (uint8)", "function allowance(address,address) view returns (uint256)", "function approve(address,uint256) returns (bool)"], S.signer);
  async function balances() {
    const me = S.me, id = netId(), out = {}, list = S.over ? Object.keys(S.over.tokens) : [...Object.keys(chain().tokens), ...Object.keys(own()).filter((k) => k === pasted())];
    await Promise.all(list.map(async (k) => {
      if (k === (S.over?.coin || "ETH")) { out[k] = await S.signer.provider.getBalance(me); return; }
      const c = erc(k); if (Number(await c.decimals()) !== (S.over ? S.over.tokens[k] : tok(k)).dec) throw new Error(L(`${S.over ? k : nm(k)} does not look as expected on this network, so it cannot be used.`, `${S.over ? k : nm(k)} 在该网络上与预期不符，已停止使用。`));
      out[k] = await c.balanceOf(me);
    }));
    if (me === S.me && id === netId()) S.bal = out;
  }
  async function connect(w) {
    try {
      await w.provider.request({ method: "eth_requestAccounts" }); S.wallet = w;
      if (!w.wired) { w.wired = true; const gone = () => { if (S.wallet === w && !S.busy) { drop(); reprice(); draw(); } };
        // Wallets also announce the account that has just been connected; that is not a change.
        w.provider.on?.("accountsChanged", (a) => { if (!a?.length || (S.me && !same(a[0], S.me))) gone(); }); w.provider.on?.("chainChanged", (id) => { if (Number(id) !== Number(netId())) gone(); }); }
      await attach(); await balances(); S.note = "";
      // A connected wallet can have a lower fee.
      if (S.text) reprice();
    } catch (e) { drop(); S.note = explain(e); }
    draw();
  }
  function choose() {
    dispatchEvent(new Event("eip6963:requestProvider"));
    if (!wallets.size && !window.ethereum && CWPhone.on()) return CWPhone.show($("#pick"));
    const list = wallets.size ? [...wallets.values()] : window.ethereum ? [{ name: L("Browser wallet", "浏览器钱包"), provider: window.ethereum }] : [], box = $("#pick");
    box.innerHTML = `<h3>${L("Connect a wallet", "连接钱包")}</h3><p style="margin-top:10px">${list.length ? L("This page uses real funds. Nothing moves without your approval in the wallet.", "此页面使用真实资金。未经你在钱包中确认，不会动用任何资产。") : L("No wallet was found. Install a wallet extension, or open this site inside a wallet app.", "未找到钱包。请安装钱包扩展，或在钱包应用中打开本站。")}</p>${list.map((w, i) => `<button class="btn" data-w="${i}">${esc(w.name)}</button>`).join("")}<button class="btn ghost" data-x>${L("Close", "关闭")}</button>`;
    box.querySelectorAll("[data-w]").forEach((b) => { b.onclick = () => { box.close(); connect(list[b.dataset.w]); }; }); box.querySelector("[data-x]").onclick = () => box.close(); box.showModal();
  }

  // Sets the network of the bridge or launch page, or, with null, goes back to the network of the other pages.
  function over(net) {
    const same = Number(net ? net.id : S.chain) === Number(netId()); S.over = net; if (same) return;
    S.bal = {}; S.me = S.signer = null; if (!net) S.wallet = null; else if (S.wallet) connect(S.wallet);
  }
  function use(id) { S.linked = false; S.paste = S.pasteNote = ""; S.chain = id; store.set("cw-main", id); S.from = "ETH"; S.to = other(); S.text = ""; S.bal = {}; S.me = S.signer = null; reprice(); draw(); if (S.wallet) connect(S.wallet); }

  /* ---------- quotes ---------- */
  let timer;
  function reprice() {
    clearTimeout(timer); const turn = ++S.ask; S.price = null; S.note = "";
    if (S.ready && amount()) timer = setTimeout(async () => {
      try { const p = await ask("price", amount(), S.me); if (turn === S.ask) S.price = p; } catch (e) { if (turn === S.ask) S.note = explain(e); }
      if (turn === S.ask) paint();
    }, 700);
    paint();
  }
  const trade = () => [S.chain, S.from, S.to].join();
  // Fetches a firm quote and refuses it unless the calldata does what the screen says.
  async function firm(a) {
    const q = await ask("quote", a, S.me), want = { sell: tok(S.from).address, buy: tok(S.to).address, amount: a, slippageBps: S.slip, taker: S.me, feeToken: tok(feeKey()).address };
    const { settler, min, out } = CWVerify.checkQuote({ ethers, config: C, want, quote: q });
    if (!await CWVerify.isGenuine({ ethers, config: C, provider: S.signer.provider, settler })) throw new Error(L("Quote refused: 0x's registry does not list this contract as genuine.", "已拒绝报价：0x 注册表未将该合约列为正版。"));
    return { q, min, out, a, at: Date.now(), of: trade() };
  }
  // Compares the rate with that of a trade a hundredth of the size. Null when that cannot be measured.
  async function impact(a, out) {
    const small = a / 100n; if (!small) return null;
    try { const p = await ask("price", small, S.me); return Math.max(0, 100 * (1 - Number(out) / Number(a) / (Number(p.buyAmount) / Number(small)))); } catch { return null; }
  }
  // What selling a pasted token straight back would return. Says so when no route back exists, a common sign of a trap.
  async function wayBack(out) {
    try { const p = await ask("price", out, S.me, S.to, S.from); return { back: BigInt(p.buyAmount), tax: p.tax?.from }; } catch (e) { return { none: e.api === "no_liquidity" }; }
  }
  const feeKey = () => T.feeSide(S.from) === "to" ? S.to : S.from;
  // What 0x itself takes, in the token it takes it in.
  const zeroEx = (q) => { const f = q.fees.zeroExFee; if (!f || !BigInt(f.amount)) return null; const s = [S.from, S.to].find((k) => same(tok(k).address, f.token)); if (!s) return { text: L("charged in another token", "以其他代币收取"), pct: null };
    const x = BigInt(f.amount), base = s === S.from ? BigInt(q.sellAmount) : BigInt(q.buyAmount) + x; return { text: show(x, s), pct: 100 * Number(x) / Number(base) }; };
  const pct = (n, digits = 2) => n.toLocaleString(loc(), { maximumFractionDigits: digits }) + "%";
  const feeRows = (q) => { const z = zeroEx(q), mine = (q.feeBps ?? C.fee.bps) / 100, less = mine < FEE, f = BigInt(q.fees.integratorFee?.amount || 0); return `<dt>${less ? L(`Cropwell fee for CWELL holders (${mine}% instead of ${FEE}%), to the project owner`, `CWELL 持有者的 Cropwell 费用（${mine}%，原为 ${FEE}%），归项目方`) : L(`Cropwell fee (${FEE}%), to the project owner`, `Cropwell 费用 (${FEE}%)，归项目方`)}</dt><dd>${show(f, feeKey())}</dd><dt>${L("0x fee, to 0x", "0x 费用，归 0x")}</dt><dd>${z ? z.text + (z.pct == null ? "" : ` (${pct(z.pct)})`) : L("none on this trade", "本次交易无")}</dd>
    <dt>${L("Both fees together", "两项费用合计")}</dt><dd>${z?.pct == null && z ? "–" : L("about ", "约 ") + pct(mine + (z?.pct || 0), 3)}</dd>`; };

  /* ---------- review, approve, send ---------- */
  function note(label, text) { const x = { label, text, state: "", chain: netId() }; S.log.unshift(x); S.log.length = Math.min(S.log.length, 10); log(); return x; }
  async function track(label, start) {
    const x = note(label, L("Waiting for approval in the wallet", "等待在钱包中确认"));
    try {
      const t = await start(); x.hash = t.hash; x.text = L("Sent, waiting for the network", "已发送，等待网络确认"); log();
      await t.wait(); x.state = "ok"; x.text = L("Confirmed", "已确认");
    } catch (e) { x.state = "bad"; x.text = explain(e); throw e; } finally { log(); }
  }
  async function review(moved) {
    const a = amount(); if (S.busy || !a) return;
    S.busy = true; S.note = ""; paint();
    try {
      await attach(); await balances();
      if (a > S.bal[S.from]) throw new Error(L("That is more than your balance.", "超过你的余额。"));
      const f = await firm(a), [hit, way] = await Promise.all([impact(a, f.out), T.isAddress(S.to) ? wayBack(f.out) : null]), need = S.from !== "ETH" && await erc(S.from).allowance(S.me, C.allowanceHolder) < a;
      S.busy = false; paint(); sheet(f, hit, need, moved, way);
    } catch (e) { S.busy = false; S.note = explain(e); paint(); }
  }
  function sheet(f, hit, need, moved, way) {
    const box = $("#pick"), n = chain(), net = f.q.totalNetworkFee ? Number(ethers.formatEther(f.q.totalNetworkFee)).toLocaleString(loc(), { maximumSignificantDigits: 3 }) + " ETH" : L("shown in your wallet", "见钱包");
    const k = pasted(), lost = way?.back != null ? Math.max(0, 100 * (1 - Number(way.back) / Number(f.a))) : null, signs = k ? warnings(k, f.q) : [];
    if (way?.tax && !signs.some(([t]) => /sell|卖出时会收取/.test(t))) signs.push([L(`It takes a ${way.tax / 100}% tax when you sell. That is not Cropwell's fee.`, `卖出时会收取 ${way.tax / 100}% 的税，这不是 Cropwell 的费用。`), way.tax > 1000 ? "bad" : "warn"]);
    const stuck = !!way?.none, block = stuck || (hit != null && hit > 15), warn = hit == null ? L("The price impact could not be measured. Compare the rate with another source before you confirm.", "无法测算价格影响，确认前请与其他来源比较汇率。") : hit > 3 ? L(`This trade is large for the market: you lose about ${pct(hit)} on price.`, `该交易相对市场偏大：价格上约损失 ${pct(hit)}。`) + (hit > 15 ? " " + L("It is blocked above 15%. Use a smaller amount.", "超过 15% 已被阻止，请减少数量。") : "") : "";
    box.innerHTML = `<h3>${S.act?.title || L("Check this swap", "核对兑换")}</h3>${moved ? `<p class="note">${L("The price changed. These are the new numbers.", "价格已变动，以下为最新数字。")}</p>` : ""}
      <dl class="kv"><dt>${L("You pay", "支付")}</dt><dd>${show(f.a, S.from, 18)}</dd><dt>${L("You receive about", "约可收到")}</dt><dd>${show(f.out, S.to, 8)}</dd><dt>${L("Minimum received", "最少收到")}</dt><dd>${show(f.min, S.to, 8)}</dd><dt>${L("Slippage limit", "滑点上限")}</dt><dd>${S.slip / 100}%</dd>
      ${feeRows(f.q)}<dt>${L("Price impact", "价格影响")}</dt><dd>${hit == null ? "–" : pct(hit)}</dd>${way ? `<dt>${L("If you sold it straight back", "如果立即卖回")}</dt><dd>${lost == null ? "–" : `${L("about", "约")} ${show(way.back, S.from)} (−${pct(lost)})`}</dd>` : ""}<dt>${L("Network cost, estimated", "网络费用（估算）")}</dt><dd>${net}</dd><dt>${L("Network", "网络")}</dt><dd>${n.name}</dd><dt>${L("Route", "路径")}</dt><dd>${esc(f.q.sources.join(", ").replaceAll("_", " ")) || "0x"}</dd></dl>
      <p class="small" style="margin-top:12px">${L("The Cropwell fee goes to", "Cropwell 费用收款地址")} <a href="${n.scan}/address/${C.fee.recipient}" target="_blank" rel="noreferrer" style="overflow-wrap:anywhere">${C.fee.recipient}</a>. ${L("Both fees and the pools' own fees are already taken out of the amount you receive. The network cost is extra.", "两项费用及资金池自身的手续费已从到账数量中扣除，网络费用另计。")}</p>
      ${warn ? `<p class="note">${warn}</p>` : ""}${stuck ? `<p class="note">${L("Blocked: 0x finds no way to sell this token back, so your money could be stuck in it.", "已阻止：0x 找不到卖回该代币的路径，你的资金可能被困。")}</p>` : way && lost == null ? `<p class="note">${L("We could not check whether this token can be sold back.", "我们无法检查该代币能否卖回。")}</p>` : ""}
      ${k ? `<div class="note"><b>${L("Cropwell has not checked this token.", "Cropwell 未核查此代币。")}</b> ${L("Anyone can create a token with any name. Compare the whole address with one from a source you trust:", "任何人都可以用任意名称创建代币。请将完整地址与可信来源核对：")} <a href="${n.scan}/token/${k}" target="_blank" rel="noreferrer" style="overflow-wrap:anywhere">${ethers.getAddress(k)}</a>${warnList(signs)}</div>${k === S.to ? `<label class="tick"><input type="checkbox" id="m-sure"> ${L("I compared the address, and I know I can lose everything I pay.", "我已核对地址，并了解可能损失全部支付金额。")}</label>` : ""}` : ""}${need ? `<p class="small" style="margin-top:12px">${L(`Your wallet will ask twice: first to let 0x use exactly ${show(f.a, S.from, 18)}, then to swap.`, `钱包会请求两次：先授权 0x 使用 ${show(f.a, S.from, 18)}（仅此数量），然后兑换。`)}</p>` : ""}
      <button class="btn" data-ok${block || k && k === S.to ? " disabled" : ""}>${need ? L("Approve and swap", "授权并兑换") : S.act?.ok || L("Swap with real funds", "使用真实资金兑换")}</button><button class="btn ghost" data-x>${L("Cancel", "取消")}</button>`;
    box.querySelector("[data-x]").onclick = () => box.close(); box.querySelector("[data-ok]").onclick = () => { box.close(); run(f, need); };
    if (box.querySelector("#m-sure")) box.querySelector("#m-sure").onchange = (e) => { box.querySelector("[data-ok]").disabled = block || !e.target.checked; };
    if (!box.open) box.showModal();
  }
  async function run(f, need) {
    if (S.busy) return;
    S.busy = true; paint(); let moved = false;
    // Opening another page halfway must not turn this into another trade.
    const still = () => { if (f.of !== trade()) throw new Error(L("The page changed during this trade. Start again.", "交易过程中页面已更改，请重新开始。")); };
    try {
      still();
      const who = S.me; await attach(); if (S.me !== who) throw new Error(L("The wallet account changed. Start again.", "钱包账户已更改，请重新开始。"));
      still(); if (need) await track(L(`Allow ${show(f.a, S.from, 18)}`, `授权 ${show(f.a, S.from, 18)}`), () => erc(S.from).approve(C.allowanceHolder, f.a));
      // A quote is only good for moments. A worse one goes back on screen instead of into the wallet.
      still(); if (need || Date.now() - f.at > 20000) { const g = await firm(f.a); still(); if (g.min < f.min) moved = true; else f = g; }
      if (!moved) {
        const t = f.q.transaction, tx = { to: t.to, data: t.data, value: BigInt(t.value || 0) };
        await track(L(`Swap ${show(f.a, S.from)} to ${nm(S.to)}`, `将 ${show(f.a, S.from)} 兑换为 ${nm(S.to)}`), async () => S.signer.sendTransaction({ ...tx, gasLimit: await S.signer.estimateGas(tx) * 12n / 10n }));
        S.text = ""; S.price = null; S.linked = false;
      }
    } catch (e) { S.note = explain(e); }
    S.busy = false;
    try { await balances(); } catch { /* the old balances stay on screen; the log shows the outcome */ }
    if (moved) { paint(); return review(true); }
    draw();
  }

  /* ---------- screen ---------- */
  function log() {
    const el = $("#m-log"); if (!el) return;
    el.innerHTML = S.log.length ? `<ul class="log" aria-live="polite">${S.log.map((x) => `<li><b>${esc(x.label)}</b><span class="${x.state}">${esc(x.text)}</span>${x.hash ? ` · <a href="${(C.bridge.nets[x.chain] || C.launchNet(x.chain)).scan}/tx/${esc(x.hash)}" target="_blank" rel="noreferrer">${L("View", "查看")}</a>` : ""}</li>`).join("")}</ul>` : `<p>${L("Nothing sent yet.", "尚未发送交易。")}</p>`;
  }
  function paint() {
    if (!$("#m-go")) return;
    const a = amount(), max = spendable(), p = S.price, over = a && max != null && a > max;
    $("#m-bal").textContent = S.bal[S.from] == null ? "–" : show(S.bal[S.from], S.from); $("#m-got").textContent = p ? show(BigInt(p.buyAmount), S.to, 8).split(" ")[0] : "–";
    $("#m-info").innerHTML = p ? `<dt>${L("Minimum received", "最少收到")}</dt><dd>${show(BigInt(p.minBuyAmount), S.to, 8)}</dd>${feeRows(p)}` : `<dt>${L(`Cropwell fee, to the project owner`, `Cropwell 费用，归项目方`)}</dt><dd>${FEE}%</dd><dt>${L("0x fee on some pairs, to 0x", "部分交易对的 0x 费用，归 0x")}</dt><dd>0.15%</dd>`;
    $("#m-hint").textContent = S.note || (S.text && !a ? L("Enter a number above zero.", "请输入大于零的数字。") : over ? (S.from === "ETH" ? L("More than your balance, after keeping a little ETH for the network cost.", "扣除少量网络费用后，超过你的余额。") : L("That is more than your balance.", "超过你的余额。")) : "");
    if (pasted() && $("#m-signs")) $("#m-signs").innerHTML = scans[S.chain + pasted()]?.busy ? `<p>${L("Checking for warning signs…", "正在检查风险迹象…")}</p>` : warnList(warnings(pasted(), p)) || `<p>${L("GoPlus' public scan reports no known warning signs. That does not make it safe.", "GoPlus 公开扫描未发现已知风险迹象，但这并不代表安全。")}</p>`;
    const go = $("#m-go"); go.textContent = !S.ready ? L("Not open yet", "尚未开放") : !S.me ? L("Connect wallet", "连接钱包") : S.busy ? L("Working…", "处理中…") : S.act?.go || L("Review swap", "核对兑换"); go.disabled = !S.ready || S.busy || (!!S.me && (!a || over || !p));
    root.querySelectorAll("select,input,.seg button,.flip,#m-wallet").forEach((x) => { x.disabled = S.busy; });
  }
  function draw() {
    if (root.hidden) return;
    S.act = null;   // The Earn page's staking form sets its own words here.
    if (S.over && location.hash !== "#bridge" && !location.hash.startsWith("#launch") && !S.busy) over(null);
    if (/^#earn(\/|$)/.test(location.hash)) return CW.drawEarn();
    if (location.hash === "#bridge") return CW.drawBridge();
    if (location.hash === "#pool") return CW.drawPool();
    if (location.hash.startsWith("#launch")) return CW.drawLaunch();
    if (location.hash === "#futures") return CW.drawFutures();
    const opts = (list, sel) => list.map(([k, t]) => `<option value="${k}"${k === sel ? " selected" : ""}>${t}</option>`).join(""), names = [...Object.keys(chain().tokens).map((k) => [k, k]), ...Object.keys(own()).map((k) => [k, nm(k)])], row = ([k, t]) => `<dt>${k}<br><span class="small">${t.name}</span></dt><dd>${k === "ETH" ? L("native", "原生") : `<a href="${chain().scan}/token/${t.address}" target="_blank" rel="noreferrer">${short(t.address)}</a>`}</dd>`;
    const bridged = [S.from, S.to].some((k) => tok(k).bridged), k = pasted(); rescan();
    root.innerHTML = `<div class="bar"><h1 class="h2">${L("Swap on mainnet", "主网兑换")}</h1><div class="ctl"><label class="sr" for="m-net">${L("Network", "网络")}</label><select id="m-net">${opts(Object.entries(C.chains).map(([k, n]) => [k, n.name]).reverse(), S.chain)}</select><button class="btn" id="m-wallet" type="button">${S.me ? short(S.me) : L("Connect wallet", "连接钱包")}</button></div></div>
      <p class="note" style="margin:0 0 18px;max-width:none">${L("This page uses real money. Swaps are final and you can lose money. Cropwell never holds your funds.", "此页面使用真实资金。兑换不可撤销，你可能会亏损。Cropwell 从不保管你的资金。")}</p>
      ${S.ready === false ? `<section class="panel"><h2>${L("Mainnet swaps are not open yet", "主网兑换尚未开放")}</h2><p>${L("You can look around here, but you cannot swap right now.", "你可以先在此浏览，但目前无法兑换。")}</p></section>` : ""}
      <div class="cols"><section class="panel"><h2>${L("Swap", "兑换")}</h2>
        ${S.linked ? `<p class="note">${L("A link filled in this trade. Check the network, both tokens and the amount before you continue.", "此交易由链接自动填写。继续之前，请核对网络、两种代币和数量。")}</p>` : ""}
        <div class="f"><header><label for="m-amt">${L("You pay", "支付")}</label><span>${L("Balance", "余额")} <span id="m-bal">–</span></span></header><div><input id="m-amt" inputmode="decimal" autocomplete="off" placeholder="0.0" value="${esc(S.text)}"><button type="button" id="m-max">${L("Max", "最大")}</button><select id="m-from" aria-label="${L("Asset to pay", "支付资产")}">${opts(names, S.from)}</select></div></div>
        <button class="flip" id="m-flip" type="button" aria-label="${L("Switch direction", "切换方向")}">⇅</button>
        <div class="f"><header><span>${L("You receive about", "约可收到")}</span></header><div><output id="m-got">–</output><select id="m-to" aria-label="${L("Asset to receive", "收到资产")}">${opts(names.filter(([k]) => pairOk(S.from, k)), S.to)}</select></div></div>
        ${bridged ? `<p class="note">${L("USDT on Base is a bridged version. Tether does not issue or redeem it.", "Base 上的 USDT 为跨链版本，并非由 Tether 发行，Tether 也不负责赎回。")}</p>` : ""}
        <div class="paste"><label for="m-paste">${L("Another token? Paste its contract address", "其他代币？粘贴其合约地址")}</label><div><input id="m-paste" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="0x…" value="${esc(S.paste || "")}"><button class="btn ghost" type="button" id="m-add">${L("Use", "使用")}</button></div>${S.pasteNote ? `<p class="hint" role="status">${esc(S.pasteNote)}</p>` : ""}</div>
        ${k ? `<div class="note" id="m-token"><b>${esc(tok(k).name || nm(k))}</b><br>${L("Cropwell has not checked this token, and anyone can create one with any name. Compare the whole address:", "Cropwell 未核查此代币，任何人都可以用任意名称创建代币。请核对完整地址：")} <a href="${chain().scan}/token/${k}" target="_blank" rel="noreferrer" style="overflow-wrap:anywhere">${ethers.getAddress(k)}</a><div id="m-signs"></div><button type="button" class="plain" id="m-forget">${L("Remove from my list", "从我的列表中移除")}</button></div>` : ""}
        <div class="seg"><span>${L("Slippage limit", "滑点上限")}</span>${C.slippageBps.map((x) => `<button type="button" data-ms="${x}" aria-pressed="${x === S.slip}">${x / 100}%</button>`).join("")}</div>
        <dl class="kv" id="m-info"></dl><p class="hint" id="m-hint" role="status"></p><div class="acts"><button class="btn big" id="m-go" type="button"></button></div>
        <p class="small" style="margin-top:14px">${L("Prices and routes come from 0x, which receives your amount and wallet address to make a quote. 0x's contracts are not Cropwell's and carry their own risk.", "价格和路径由 0x 提供；为生成报价，0x 会收到你的数量和钱包地址。0x 的合约不属于 Cropwell，有其自身风险。")}</p></section>
      <aside><section class="panel"><h3>${L("Tokens on this page", "本页代币")}</h3><dl class="kv">${Object.entries(chain().tokens).map(row).join("")}</dl>${S.chain === "4663" ? `<p class="small" style="margin-top:14px">${L("We found no official USDC or USDT on Robinhood Chain, so only USDG is listed.", "我们未找到 Robinhood Chain 上的官方 USDC 或 USDT，因此仅列出 USDG。")}</p>` : ""}<p class="small" style="margin-top:14px">${L("CWELL is not listed. The token does not exist yet. Tokens you paste stay in this browser and are not checked by Cropwell. Warning signs come from GoPlus, which receives only the token's address.", "未列出 CWELL，该代币尚不存在。你粘贴的代币只保存在此浏览器中，Cropwell 不作核查。风险迹象来自 GoPlus，它只会收到代币地址。")}</p></section>
      <section class="panel"><h3>${L("Transactions", "交易状态")}</h3><div id="m-log"></div></section></aside></div>`;
    const reset = () => { S.linked = false; reprice(); draw(); };
    $("#m-net").onchange = (e) => use(e.target.value);
    $("#m-wallet").onclick = choose; $("#m-amt").oninput = (e) => { S.text = e.target.value; reprice(); };
    $("#m-max").onclick = () => { const m = spendable(); if (m == null) return; S.text = ethers.formatUnits(m, tok(S.from).dec); $("#m-amt").value = S.text; reprice(); };
    $("#m-from").onchange = (e) => { const was = S.from; S.from = e.target.value; if (!pairOk(S.from, S.to)) S.to = pairOk(S.from, was) ? was : other(); S.text = ""; reset(); };
    $("#m-to").onchange = (e) => { S.to = e.target.value; reset(); }; $("#m-flip").onclick = () => { [S.from, S.to] = [S.to, S.from]; S.text = ""; reset(); };
    root.querySelectorAll("[data-ms]").forEach((b) => { b.onclick = () => { S.slip = Number(b.dataset.ms); reset(); }; });
    $("#m-go").onclick = () => S.me ? review() : choose();
    $("#m-add").onclick = () => add($("#m-paste").value); $("#m-paste").onkeydown = (e) => { if (e.key === "Enter") add(e.target.value); }; $("#m-paste").oninput = (e) => { S.paste = e.target.value; };
    if (k) $("#m-forget").onclick = () => forget(k);
    log(); paint();
  }
  // The Earn, Liquidity and Launch pages (mainnet-earn.js, mainnet-pool.js, mainnet-launchpad.js) use the same wallet, network and transaction list.
  // The trade on screen as a link, for opening it in a wallet app.
  CW.tradePath = () => { const t = CWLink.read([S.chain, S.from, S.to, S.text.trim()].join("/"), C); return t ? CWLink.path(t) : "/swap/"; };
  CW.real = { S, chain, attach, balances, connect, choose, use, over, explain, note, track, log, draw, short, esc, lookUp, signsOf, warnList, swapFor: add };
  // The staking form on the Earn page is this swap form with the two tokens fixed.
  Object.assign(CW.real, { review, reprice, paint, spendable, tok });
  CW.listeners.push(draw);
  CW.showMainnet = () => {
    S.note = ""; draw();
    if (!S.ready) api({ kind: "status" }).then((x) => { S.ready = x.ready === true; }, () => { S.ready = false; }).then(() => { if (S.ready && S.text) reprice(); draw(); });
  };
}
