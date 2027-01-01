/* global ethers, CWMainnet, CWVault */
// The Earn page's list: every option side by side, with yearly rates (APY and APR), deposits and what can be taken out now.
// Vaults (lending) and staking are two sections. All figures come from Morpho and the staking firms themselves when the page opens. None are kept here.
(function (root) {
  // Interest is added all the time, so the yearly rate without interest on interest is the logarithm of the one with it.
  const aprOf = (apy) => Math.log(1 + apy);
  // Lido states a simple yearly rate (APR, in percent) and adds rewards once a day.
  const apyOfDaily = (apr) => (1 + apr / 365) ** 365 - 1;
  const KINDS = ["major", "mixed", "rwa", "staking"];
  // Default order: loans against Bitcoin and ETH first, small vaults last. Never by rate unless the visitor asks.
  const rank = (o) => (o.small ? 10 : 0) + Math.min(...o.kinds.map((k) => ({ major: 0, staking: 1, mixed: 2, rwa: 3 })[k]));
  const matches = (o, f) => (f.token === "all" || o.asset === f.token || (f.token === "ETH" && (o.asset === "WETH" || o.kinds.includes("staking")))) && (f.net === "all" || o.chain === f.net) && (f.kind === "all" || o.kinds.includes(f.kind));
  function order(list, by, stats) {
    const n = (o) => { const x = stats[o.id]; return by === "rate" ? x?.week : by === "free" && x?.total ? Number(x.free) / Number(x.total) : null; };
    return by === "safe" ? list.toSorted((a, b) => rank(a) - rank(b)) : list.toSorted((a, b) => (n(b) ?? -1) - (n(a) ?? -1));
  }
  // Each staking firm's own recent rate, as an APY. Lido: seven-day average APR. Coinbase: APY. Rocket Pool: APR. Null when the answer has another shape.
  const sane = (n) => n > 0 && n < 0.5 ? n : null;
  const STAKING = {
    "lido-wsteth": { url: "https://eth-api.lido.fi/v1/protocol/steth/apr/sma", read: (x) => sane(apyOfDaily(Number(x?.data?.smaApr) / 100)) },
    "coinbase-cbeth": { url: "https://api.exchange.coinbase.com/wrapped-assets/CBETH", read: (x) => sane(Number(x?.apy)) },
    "rocket-pool-reth": { url: "https://api.rocketpool.net/mainnet/reth/apr", read: (x) => sane(apyOfDaily(Number(x?.yearlyAPR) / 100)) },
  };
  // What going in and out costs in fees, as a share: the project's fee and 0x's 0.15%, both twice. And how many months of rewards that is.
  const roundTrip = (feeBps) => 2 * (feeBps + 15) / 10000, monthsBack = (cost, apy) => apy > 0 ? 12 * cost / aprOf(apy) : null;
  // The collateral tokens in Morpho's answer about a vault's limits, with the money lent against each, added up over its markets: [address, amount].
  function collateral({ ethers, answer }) {
    const abi = ethers.AbiCoder.defaultAbiCoder(), sum = new Map();
    for (const c of answer.data.allocations.flatMap((a) => a.caps)) if (c.cap_type === "market_v1" && Number(c.allocated_assets) > 0) {
      const token = abi.decode(["string", "address", "tuple(address,address,address,address,uint256)"], c.cap_data)[2][1]; if (token !== ethers.ZeroAddress) sum.set(token, (sum.get(token) || 0) + Number(c.allocated_assets));
    }
    return [...sum];
  }
  const api = { collateral, aprOf, apyOfDaily, KINDS, rank, matches, order, STAKING, roundTrip, monthsBack };
  if (typeof module === "object") { module.exports = api; return; }

  const CW = root.CW, { L } = CW, C = CWMainnet, $ = (s) => document.querySelector(s), stats = {}, F = { token: "all", net: "all", kind: "all", by: "safe" };
  let type = "all";
  const LIST = [...C.vaults, ...C.stakes], COST = roundTrip(C.fee.bps);
  const loc = () => CW.lang === "zh" ? "zh-CN" : "en-US", pct = (n) => (n * 100).toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
  const big = (x, o) => (Number(x) / 10 ** C.chains[o.chain].tokens[o.asset].dec).toLocaleString(loc(), { notation: "compact", maximumSignificantDigits: 3 }) + " " + o.asset;
  const kind = (k) => ({ major: L("Bitcoin and ETH", "比特币和 ETH"), mixed: L("Wider mix of crypto", "多种加密资产"), rwa: L("RWA and stocks", "RWA 与股票"), staking: L("Staking", "质押") })[k];
  // What stands behind each option, in one line. The option's own page shows today's shares.
  const BACK = () => ({
    "steakhouse-prime-usdc": L("Loans against Bitcoin and ETH", "以比特币和 ETH 作抵押的贷款"), "gauntlet-usdc-prime": L("Loans against Bitcoin and ETH", "以比特币和 ETH 作抵押的贷款"),
    "steakhouse-prime-eth": L("Loans against staked ETH", "以质押 ETH 作抵押的贷款"), "gauntlet-weth-balanced": L("Loans against staked ETH, some restaked", "以质押 ETH 作抵押的贷款，部分为再质押"),
    "steakhouse-prime-eurc": L("Loans against Bitcoin and ETH, in euro", "以比特币和 ETH 作抵押的欧元贷款"), "moonwell-frontier-cbbtc": L("Loans against staked Bitcoin", "以质押比特币作抵押的贷款"),
    "steakhouse-high-yield-usdc": L("Loans against Bitcoin, private credit, smaller coins and a few tokenized stocks", "以比特币、私募信贷、较小币种和少量代币化股票作抵押的贷款"),
    "clearstar-cbassets": L("Loans against XRP, Bitcoin, Solana and other coins", "以 XRP、比特币、Solana 等币种作抵押的贷款"), "clearstar-base-rwa": L("Loans against tokenized private credit and yield-bearing dollars", "以代币化私募信贷和生息美元作抵押的贷款"),
    "steakhouse-usdg": L("Loans against synthetic dollars, private credit and some tokenized stocks", "以合成美元、私募信贷和部分代币化股票作抵押的贷款"), "yearn-stonk-usdg": L("Built for loans against tokenized stocks; much of it can sit in other loans", "面向以代币化股票作抵押的贷款；大部分资金可能在其他贷款中"),
    "lido-wsteth": L("ETH staked by Lido, the largest staking service", "由最大的质押服务 Lido 质押的 ETH"), "coinbase-cbeth": L("ETH staked by the exchange Coinbase", "由交易所 Coinbase 质押的 ETH"),
    "rocket-pool-reth": L("ETH staked by many independent operators. Thinly traded on Base", "由众多独立运营者质押的 ETH，在 Base 上交易较少"),
  });

  /* ---------- data ---------- */
  const json = async (url, init) => { const r = await fetch(url, init); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }, num = (x) => typeof x === "number" && Number.isFinite(x) ? x : null;
  async function load(o) {
    const old = stats[o.id]; if (old?.at > Date.now() - 300000) return;
    const x = stats[o.id] = { ...old, at: Date.now() };
    if (o.swap) x.week = await json(STAKING[o.id].url).then(STAKING[o.id].read, () => null);
    else {
      const get = (p) => json(`https://api.morpho.org/v1/vaults-v2/${o.chain}:${o.address}/${p}`).then((r) => r.data);
      const [s, w, m] = (await Promise.allSettled([get("state"), get("apy-averages?lookback=seven_days"), get("apy-averages?lookback=thirty_days")])).map((r) => r.value);
      const whole = (n) => /^\d+$/.test(n) ? BigInt(n) : null; Object.assign(x, { total: whole(s?.total_assets), free: whole(s?.withdrawable_assets), week: num(w?.apy), month: num(m?.apy) });
    }
    x.done = true; if (x.week == null) x.at = 0;
  }
  const nodes = {}, node = (id) => nodes[id] ||= new ethers.JsonRpcProvider(C.chains[id].rpc, Number(id), { staticNetwork: true });
  // How much more each vault can take now, read from the network. Unknown stays undefined, and then nothing is said about it.
  const asked = {};
  function limits(id, fresh) {
    if (!fresh && asked[id]?.at > Date.now() - 300000) return asked[id].done;
    const list = C.vaults.filter((v) => v.chain === id), mine = asked[id] = { at: Date.now() }, late = new Promise((_, no) => { setTimeout(() => no(new Error("late")), 8000); });
    const read = CWVault.rooms({ ethers, runner: node(id), vaults: list }).then((all) => all.forEach((room, n) => { (stats[list[n].id] ||= {}).room = room; }));
    return mine.done = Promise.race([read, late]).catch(() => { mine.at = 0; });
  }
  const closed = (o) => stats[o.id]?.room === 0n;
  // Which assets stand behind a vault's loans right now: [name, share], largest first. Empty when Morpho lists no loans; it fails when Morpho does not answer.
  async function backing(o) {
    const found = collateral({ ethers, answer: await json(`https://api.morpho.org/v0/vaults-v2/${o.chain}:${o.address}/allocations`) }), names = await CWVault.many({ ethers, runner: node(o.chain), calls: found.map(([a]) => [a, "function name() view returns (string)"]) });
    const all = found.map(([a, x], n) => [(names[n] || CW.real.short(a)).replace(" • Robinhood Token", ` (${L("tokenized stock", "代币化股票")})`), x]), sum = all.reduce((n, [, x]) => n + x, 0);
    return all.map(([n, x]) => [n, x / sum]).sort((a, b) => b[1] - a[1]);
  }

  /* ---------- screen ---------- */
  const months = (n) => { const x = Math.max(1, Math.round(n)); return L(`about ${x} month${x === 1 ? "" : "s"}`, `约 ${x} 个月`); };
  const cells = (o) => {
    const x = stats[o.id] || {}, none = x.done ? L("not available", "暂无") : "…", v = (n, f = pct) => n == null ? `<span class="small">${none}</span>` : f(n);
    const rate = { apr: v(x.week == null ? null : aprOf(x.week)), apy: v(x.week) };
    if (o.swap) return { ...rate, cost: L("about ", "约 ") + pct(COST), even: v(monthsBack(COST, x.week), months) };
    return { ...rate, month: v(x.month), total: v(x.total, (n) => big(n, o)), free: x.total && x.free != null ? `${(100 * Number(x.free) / Number(x.total)).toLocaleString(loc(), { maximumFractionDigits: 0 })}%` : v(null) };
  };
  const RATE = () => [["apr", L("APR, past 7 days", "APR，过去 7 天")], ["apy", L("APY, past 7 days", "APY，过去 7 天")]];
  const heads = { vault: () => [...RATE(), ["month", L("APY, past 30 days", "APY，过去 30 天")], ["total", L("Deposits, all users", "全部用户存款")], ["free", L("Free to withdraw now", "当前可取")]],
    stake: () => [["apr", L("APR, recent", "APR，近期")], ["apy", L("APY, recent", "APY，近期")], ["cost", L("Fees to stake and unstake", "质押加赎回的费用")], ["even", L("Rewards needed to cover them", "抵消费用所需时间")]] };
  function rows(held) {
    if (!$("#r-vault")) return;
    const back = BACK(), esc = CW.real.esc; let n = 0;
    for (const k of ["vault", "stake"]) {
      const H = heads[k](), all = LIST.filter((o) => !!o.swap === (k === "stake")), list = order(all.filter((o) => matches(o, F)), F.by, stats), open = type === "all" || type === k;
      $("#r-" + k).innerHTML = list.map((o) => { const c = cells(o); return `<tr><th scope="row"><a href="#earn/${o.id}">${esc(o.name)}</a><span class="where">${o.asset} · ${C.chains[o.chain].name}</span><span>${back[o.id]}</span><span class="kinds">${o.kinds.map((x) => `<i>${kind(x)}</i>`).join("")}${o.small ? `<i class="warn">${L("Small vault", "规模较小")}</i>` : ""}${closed(o) ? `<i class="warn">${L("No deposits right now", "暂不接受存款")}</i>` : ""}${held?.[o.id] ? `<i class="mine">${L("You have", "你持有")} ${esc(held[o.id])}</i>` : ""}</span></th>${H.map(([id, t]) => `<td data-h="${t}" class="${id}">${c[id]}</td>`).join("")}<td class="go"><a class="btn ghost" href="#earn/${o.id}" aria-label="${o.swap ? L("Stake with", "质押：") : L("Open", "打开")} ${esc(o.name)}">${o.swap ? L("Stake", "质押") : L("Open", "打开")}</a></td></tr>`; }).join("");
      $(`#r-${k}-box`).hidden = !open || !list.length; if (open) n += list.length;
    }
    document.querySelectorAll("[data-type]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.type === type));
    $("#r-none").hidden = n > 0; $("#r-count").textContent = L(`${n} of ${LIST.length} options`, `${n} / ${LIST.length} 个选项`);
  }
  function draw(box, held) {
    const S = CW.real.S, tokens = ["USDC", "USDG", "ETH", "EURC", "cbBTC"], sel = (id, label, list) => `<div><label for="r-${id}">${label}</label><select id="r-${id}">${list.map(([k, t]) => `<option value="${k}"${k === F[id] ? " selected" : ""}>${t}</option>`).join("")}</select></div>`;
    box.innerHTML = `<div class="bar"><h1 class="h2">${L("Earn: vaults and staking", "赚取收益：金库与质押")}</h1><div class="ctl"><button class="btn" id="m-wallet" type="button">${S.me ? CW.real.short(S.me) : L("Connect wallet", "连接钱包")}</button></div></div>
      <p class="note" style="margin:0 0 18px;max-width:none">${L("These options use real money, and you can lose it. Rates are from the past, change all the time and are not a promise. A higher rate usually means more risk.", "这些选项使用真实资金，你可能会亏损。收益率为历史数据，随时变化，并非承诺。收益率越高，通常风险也越高。")}</p>
      <div class="seg types"><span class="sr">${L("Show", "显示")}</span>${[["all", L("All", "全部")], ["vault", L("Vaults", "金库")], ["stake", L("Stake", "质押")]].map(([k, t]) => `<button type="button" data-type="${k}" aria-pressed="${k === type}">${t} <small>${k === "all" ? LIST.length : k === "vault" ? C.vaults.length : C.stakes.length}</small></button>`).join("")}</div>
      <p class="small" style="margin-bottom:16px;max-width:none">${L("Uniswap pools have their own page, with each pool's past fees as a yearly rate:", "Uniswap 资金池有单独的页面，列出每个池过往手续费的年化率：")} <a href="#pool">${L("Liquidity", "流动性")}</a></p>
      <section class="panel"><div class="filters">
        ${sel("token", L("Token", "代币"), [["all", L("All tokens", "全部代币")], ...tokens.map((t) => [t, t === "ETH" ? L("ETH and staked ETH", "ETH 与质押 ETH") : t === "cbBTC" ? L("Bitcoin (cbBTC)", "比特币（cbBTC）") : t])])}
        ${sel("net", L("Network", "网络"), [["all", L("All networks", "全部网络")], ...Object.entries(C.chains).reverse().map(([k, c]) => [k, c.name])])}
        ${sel("kind", L("What backs it", "支撑资产"), [["all", L("Anything", "全部")], ...KINDS.map((k) => [k, kind(k)])])}
        ${sel("by", L("Order", "排序"), [["safe", L("Simplest backing first", "支撑资产较简单者优先")], ["rate", L("Highest past rate", "历史收益率最高")], ["free", L("Most free to withdraw", "可取比例最高")]])}</div>
        <p class="small" id="r-count" role="status"></p>
        <p id="r-none" hidden>${L("No option fits these filters.", "没有符合筛选条件的选项。")} <button type="button" class="plain" id="r-clear">${L("Clear the filters", "清除筛选")}</button></p></section>
      ${[["vault", L("Vaults", "金库"), L("You lend a token, and borrowers pay interest on it. You withdraw the same token.", "你出借代币，由借款人支付利息，取回的是同一种代币。")], ["stake", L("Stake ETH", "质押 ETH"), L("You swap ETH for a token that stands for staked ETH. Rewards make each token worth more ETH over time. To unstake, you swap back.", "你把 ETH 兑换为代表质押 ETH 的代币。奖励会使每枚代币逐渐对应更多 ETH。赎回时再兑换回 ETH。")]].map(([k, t, about]) => `<section class="panel rates" id="r-${k}-box"><h2>${t}</h2><p>${about}</p><table><thead><tr><th scope="col">${L("Option", "选项")}</th>${heads[k]().map(([id, x]) => `<th scope="col" class="${id}">${x}</th>`).join("")}<td></td></tr></thead><tbody id="r-${k}"></tbody></table></section>`).join("")}
      <div class="trio"><section class="panel"><h2>${L("APY and APR", "APY 与 APR")}</h2><p>${L("APR is the plain yearly rate. APY also counts the interest you earn on earlier interest, so it is a little higher. An APR of 5% is an APY of about 5.13%.", "APR 是简单年利率。APY 还计入利息产生的利息，因此略高。5% 的 APR 约等于 5.13% 的 APY。")}</p><p>${L("Compare APY with APY, or APR with APR. Both are from the recent past, after the vault's or staking service's own fees.", "请用 APY 比较 APY，用 APR 比较 APR。两者均为近期历史数据，已扣除金库或质押服务自身的费用。")}</p></section>
      <section class="panel"><h2>${L("How to choose", "如何选择")}</h2><ul class="risk"><li>${L("Start with a token you already want to hold. ETH, Bitcoin and euro move against the dollar.", "先选你本来就想持有的代币。ETH、比特币和欧元相对美元会涨跌。")}</li><li>${L("Look at what backs the loans. Bitcoin and ETH are easier to sell in a crisis than smaller coins or private credit.", "查看贷款由什么支撑。危机时，比特币和 ETH 比小币种或私募信贷更容易卖出。")}</li><li>${L("Look at what is free to withdraw. When it is low, you may have to wait.", "查看当前可取比例。比例较低时，你可能需要等待。")}</li></ul></section>
      <section class="panel"><h2>${L("RWA and stocks", "RWA 与股票")}</h2><p>${L("RWA means real-world assets, such as private loans, funds and stocks, turned into tokens. In these vaults you lend dollars, and borrowers leave such tokens as security. You never own the stock.", "RWA 指代币化的现实世界资产，例如私募贷款、基金和股票。在这些金库中，你出借的是美元，借款人以这类代币作抵押，你并不持有股票。")}</p><p>${L("Tokenized stocks themselves are not offered here. They pay no interest, and their issuers bar people in the US and some other countries.", "本站不提供代币化股票本身。它们不产生利息，而且发行方禁止美国及其他一些国家的居民购买。")}</p></section></div>
      <p class="small">${L("Every vault here is listed by Morpho, open to everyone and run by the firm named on its page. Cropwell is not connected with these firms and takes no fee on these vaults. Staking and unstaking are swaps, with the usual swap fee. Figures come from Morpho, Lido, Coinbase, Rocket Pool and the public nodes of Base and Robinhood Chain, which see your internet address when this page asks for them.", "此处的每个金库均由 Morpho 收录，向所有人开放，并由其页面所示的机构管理。Cropwell 与这些机构没有关联，也不对这些金库收费。质押和赎回属于兑换，收取通常的兑换费。数据来自 Morpho、Lido、Coinbase、Rocket Pool 以及 Base 和 Robinhood Chain 的公共节点，本页请求数据时它们会看到你的网络地址。")}</p>`;
    $("#m-wallet").onclick = CW.real.choose; document.querySelectorAll("[data-type]").forEach((b) => { b.onclick = () => { type = b.dataset.type; rows(root.CWRates.held); }; }); for (const id of Object.keys(F)) $("#r-" + id).onchange = (e) => { F[id] = e.target.value; rows(root.CWRates.held); };
    $("#r-clear").onclick = () => { Object.assign(F, { token: "all", net: "all", kind: "all" }); type = "all"; draw(box, held); }; rows(held);
    for (const id of Object.keys(C.chains)) limits(id).then(() => rows(root.CWRates.held));
    Promise.all(LIST.map((o) => load(o).then(() => rows(root.CWRates.held)))).catch(() => {});
  }
  root.CWRates = { ...api, LIST, stats, load, limits, closed, backing, kind, BACK, draw, rows, pct, big, months, COST };
})(globalThis);
