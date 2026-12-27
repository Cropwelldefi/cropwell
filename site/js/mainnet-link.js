// A link that fills in the swap form: /swap/<chain>/<pay>/<receive>/<amount>. It can only name listed networks and tokens and an amount.
// It cannot carry an address, a fee or a slippage limit, and it never starts a swap.
(function (root) {
  const amountOk = (t, dec) => /^\d{1,15}(\.\d{1,18})?$/.test(t) && (t.split(".")[1] || "").length <= dec && /[1-9]/.test(t);
  // Turns "8453/ETH/USDC/0.002" into a trade, or null when any part is not allowed.
  function read(text, config) {
    const [chain, from, to, amount, ...rest] = String(text || "").split("/"), c = Object.hasOwn(config.chains, chain) && config.chains[chain];
    if (!c || rest.length || !Object.hasOwn(c.tokens, from) || !Object.hasOwn(c.tokens, to ?? "") || !config.pairOk(from, to) || !amountOk(amount || "", c.tokens[from].dec)) return null;
    return { chain, from, to, amount };
  }
  const path = ({ chain, from, to, amount }) => `/swap/${chain}/${from}/${to}/${amount}`;
  if (typeof module === "object") { module.exports = { read, path }; return; }
  root.CWLink = { read, path };
  // On the /swap/ page itself, pass the trade on to the real page, which reads and checks it.
  if (location.pathname.startsWith("/swap")) { const m = location.pathname.match(/^\/swap\/([\w.]+\/[\w.]+\/[\w.]+\/[\d.]+)\/?$/); location.replace("/" + (m ? "?trade=" + m[1] : "") + "#mainnet"); }
})(globalThis);
