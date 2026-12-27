const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path"), { onPhone, links } = require("../site/js/wallet-links.js");
const page = "https://cropwell-defi.netlify.app/swap/";
test("phones are told apart from computers", () => {
  assert.ok(onPhone("Mozilla/5.0 (Linux; Android 15; SM-S918B) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36")); assert.ok(onPhone("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"));
  assert.ok(!onPhone("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0")); assert.ok(!onPhone("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"));
});
test("wallet links lead to the swap page and nowhere else", () => {
  const l = Object.fromEntries(links(page));
  assert.equal(l.MetaMask, "https://link.metamask.io/dapp/cropwell-defi.netlify.app/swap/");
  assert.equal(new URL(new URL(l["OKX Wallet"]).searchParams.get("deeplink")).searchParams.get("dappUrl"), page);
  assert.equal(new URL(l["Base app / Coinbase Wallet"]).searchParams.get("cb_url"), page);
  for (const k of ["Bitget Wallet", "Trust Wallet"]) assert.equal(new URL(l[k]).searchParams.get("url"), page);
  assert.match(fs.readFileSync(path.join(__dirname, "../site/swap/index.html"), "utf8"), /content="0; url=\/#mainnet"[\s\S]*<\/noscript>/);
});
