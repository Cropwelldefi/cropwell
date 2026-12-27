/* global CWMainnet */
// The #stats page: CWELL burned, money in Cropwell's own vaults, and the latest swaps. All numbers come from /api/stats.
{
  const CW = window.CW, { L } = CW, $ = (s) => document.querySelector(s), page = $("#stats"), chains = CWMainnet.chains;
  let data = null, state = "loading", timer;
  const loc = () => CW.lang === "zh" ? "zh-CN" : "en-US", esc = (s) => String(s).replace(/[&<>"']/g, (m) => "&#" + m.charCodeAt(0) + ";");
  const num = (n, o) => Number(n).toLocaleString(loc(), o), usd = (n) => "$" + num(n, { minimumFractionDigits: n ? 2 : 0, maximumFractionDigits: 2 });
  const amount = (n) => num(n, Number(n) < 1 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 4 });
  const date = (t) => new Date(t * 1000).toLocaleString(loc(), { dateStyle: "medium", timeStyle: "short" });
  const side = (x) => `${x.amount == null ? "" : amount(x.amount) + " "}${x.symbol ? esc(x.symbol) : x.address ? esc(x.address.slice(0, 6) + "…" + x.address.slice(-4)) : L("unlisted token", "未列出的代币")}`;
  const link = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noreferrer">${text}</a>`;
  const STATUS = { confirmed: ["ok", () => L("Confirmed", "已确认")], failed: ["bad", () => L("Failed", "失败")], unknown: ["", () => L("Not checked", "未核实")] };

  function tile(id, value, text) { $(id + " b").textContent = value; $(id + " span").innerHTML = text; }
  function draw() {
    if (page.hidden) return;
    const none = state === "loading" ? L("Loading…", "加载中…") : L("Could not be read right now.", "目前无法读取。"), { burn, tvl, swaps } = data || {};
    tile("#st-burn", burn ? num(burn.amount, { maximumFractionDigits: 2 }) + " CWELL" : "–", !burn ? none : !burn.launched ? L("Monthly burns start after the CWELL launch.", "每月销毁在 CWELL 发行后开始。")
      : L(`${num(burn.amount / 1e7, { maximumFractionDigits: 4 })}% of the supply.`, `占供应量的 ${num(burn.amount / 1e7, { maximumFractionDigits: 4 })}%。`) + " " + link(burn.link, L("See the burn address", "查看销毁地址")));
    tile("#st-tvl", tvl ? usd(tvl.reduce((n, v) => n + v.amount, 0)) : "–", !tvl ? none : !tvl.length ? L("Deposits in Cropwell's own vaults.", "Cropwell 自有金库中的存款。")
      : tvl.map((v) => link(`${chains[v.chain].scan}/address/${v.address}`, `${amount(v.amount)} ${esc(v.asset)}, ${chains[v.chain].name}`)).join("<br>"));
    tile("#st-swaps", swaps ? num(swaps.count) + (swaps.more ? "+" : "") : "–", !swaps ? none : L(`About ${usd(swaps.volumeUsd)} in total, estimated by 0x.`, `总额约 ${usd(swaps.volumeUsd)}，由 0x 估算。`));
    $("#st-list").innerHTML = !swaps ? `<p>${none}</p>` : !swaps.list.length ? `<p>${L("Swaps completed through Cropwell appear here with their status.", "通过 Cropwell 完成的兑换会显示在这里，并附上状态。")}</p>`
      : `<ul class="txs">${swaps.list.map((t) => { const [cls, say] = STATUS[t.status] || STATUS.unknown; return `<li><b>${side(t.sell)} → ${side(t.buy)}</b><span class="when">${date(t.at)} · ${chains[t.chain].name}</span><span class="state ${cls}">${say()}</span>${link(`${chains[t.chain].scan}/tx/${t.hash}`, L("View", "查看"))}</li>`; }).join("")}</ul>`;
    $("#st-at").textContent = data ? L(`Read on ${date(data.at)}.`, `读取时间：${date(data.at)}。`) + (state === "error" ? " " + L("The latest update failed.", "最近一次更新失败。") : "") : "";
  }
  async function load() {
    clearTimeout(timer); if (page.hidden) return;
    if (!document.hidden) {
      try { const r = await fetch("/api/stats"); if (!r.ok) throw new Error("HTTP " + r.status); data = await r.json(); state = "ok"; } catch { state = "error"; }
      draw();
    }
    clearTimeout(timer); timer = setTimeout(load, 60000);
  }
  CW.listeners.push(draw);
  CW.showStats = () => { draw(); load(); };
}
