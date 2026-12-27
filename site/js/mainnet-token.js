// Tokens a visitor adds by pasting a contract address. They stay in that visitor's browser and never join the site's own list.
// The page, the price function and the token function share these rules. A pasted token is always named by its address.
(function (root) {
  const isAddress = (s) => typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s), same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  // Names come from strangers' contracts: no markup, no invisible or direction-changing characters, and short.
  const clean = (s, max) => [...String(s ?? "").normalize("NFKC").replace(/[<>&"'`\\]|[^\p{L}\p{N}\p{P}\p{S} ]/gu, "").replace(/\s+/g, " ").trim()].slice(0, max).join("");
  // The listed name of an address on this network, if it has one.
  const listed = (chain, address) => Object.keys(chain.tokens).find((k) => same(chain.tokens[k].address, address));
  // A pasted token can only be traded against a listed one.
  const pairOk = (config, a, b) => { const x = isAddress(a), y = isAddress(b); return x || y ? x !== y : config.pairOk(a, b); };
  // The project's fee is taken in the asset paid, or in the listed asset received when a pasted token is sold.
  const feeSide = (from) => isAddress(from) ? "to" : "from";

  // What the contract itself and GoPlus' public scan say. Taxes are in hundredths of a percent. Null means unknown.
  const FLAGS = { honeypot: ["is_honeypot", "bad"], sell_limit: ["cannot_sell_all", "bad"], balance_change: ["owner_change_balance", "bad"], hidden_owner: ["hidden_owner", "bad"], reclaim: ["can_take_back_ownership", "bad"],
    pausable: ["transfer_pausable", "warn"], blacklist: ["is_blacklisted", "warn"], tax_change: ["slippage_modifiable", "warn"], upgradable: ["is_proxy", "warn"], mintable: ["is_mintable", "warn"] };
  function scan(x) {
    if (!x || typeof x !== "object") return null;
    const tax = (v) => v === "" || v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Math.min(1, Number(v)) * 10000);
    return { flags: [...Object.keys(FLAGS).filter((k) => x[FLAGS[k][0]] === "1"), ...(x.is_open_source === "0" ? ["closed_source"] : [])], buyTax: tax(x.buy_tax), sellTax: tax(x.sell_tax) };
  }
  // Those signs in plain words.
  const signs = (L) => ({
    honeypot: L("The scan says this token probably cannot be sold.", "扫描显示该代币很可能无法卖出。"), sell_limit: L("You may not be able to sell all of it at once.", "你可能无法一次全部卖出。"),
    balance_change: L("Its owner can change how much you hold.", "其所有者可以更改你的持有数量。"), hidden_owner: L("It has a hidden owner.", "它有隐藏的所有者。"), reclaim: L("Control that was given up can be taken back.", "已放弃的控制权可以被收回。"),
    pausable: L("Its owner can stop all transfers.", "其所有者可以暂停所有转账。"), blacklist: L("Its owner can block addresses from selling.", "其所有者可以禁止某些地址卖出。"), tax_change: L("Its owner can change the transfer tax.", "其所有者可以更改转账税。"),
    upgradable: L("Its owner may be able to replace its code.", "其所有者可能可以替换其代码。"), mintable: L("More of it can be created at any time.", "可以随时增发。"), closed_source: L("Its code is not published.", "其代码未公开。"),
  });
  const level = (flag) => FLAGS[flag]?.[1] || "warn";
  const api = { isAddress, clean, listed, pairOk, feeSide, scan, level, signs, FLAGS: [...Object.keys(FLAGS), "closed_source"] };
  if (typeof module === "object") module.exports = api; else root.CWToken = api;
})(globalThis);
