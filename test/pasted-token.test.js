// Pasted tokens: what the site accepts, how it reads a stranger's contract, and which warning signs it passes on. No network is used.
const test = require("node:test"), assert = require("node:assert"), ethers = require("../protocol/node_modules/ethers"), config = require("../site/js/mainnet-config.js"), T = require("../site/js/mainnet-token.js");
const strange = "0x3333333333333333333333333333333333333333", other = "0x4444444444444444444444444444444444444444", coder = ethers.AbiCoder.defaultAbiCoder();

test("names from strangers cannot carry markup or hidden characters", () => {
  assert.equal(T.clean("<img src=x onerror='a'>", 40), "img src=x onerror=a"); assert.equal(T.clean("US\u202eDC\u200b\n", 16), "USDC"); assert.equal(T.clean("ＵＳＤＣ", 16), "USDC"); assert.equal(T.clean("x".repeat(99), 16).length, 16); assert.equal(T.clean(null, 9), "");
});
test("a pasted token trades only against a listed one", () => {
  assert.ok(T.pairOk(config, "ETH", strange) && T.pairOk(config, strange, "USDC") && T.pairOk(config, "ETH", "USDC")); assert.ok(!T.pairOk(config, strange, other) && !T.pairOk(config, "ETH", "WETH"));
  assert.equal(T.listed(config.chains[8453], config.chains[8453].tokens.USDC.address.toLowerCase()), "USDC"); assert.equal(T.listed(config.chains[8453], strange), undefined);
  assert.deepEqual([T.feeSide("ETH"), T.feeSide(strange)], ["from", "to"]);
});
test("the scan's unknowns stay unknown", () => {
  assert.equal(T.scan(undefined), null);
  assert.deepEqual(T.scan({ is_honeypot: "1", is_mintable: "0", is_open_source: "0", buy_tax: "", sell_tax: "0.05" }), { flags: ["honeypot", "closed_source"], buyTax: null, sellTax: 500 });
  assert.equal(T.level("honeypot"), "bad"); assert.equal(T.level("mintable"), "warn");
});
test("token function: reads the contract, copes with odd ones, sends on only the address", async (t) => {
  const { default: handler } = await import("../netlify/functions/swap.mjs"), real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  const str = (s) => coder.encode(["string"], [s]), num = (n) => coder.encode(["uint256"], [n]); let chain, scan, down = false, asked = [];
  globalThis.fetch = async (url, init) => {
    asked.push(url); if (url.startsWith("https://api.gopluslabs.io/")) return scan ? new Response(JSON.stringify({ code: 1, result: { [strange]: scan } })) : new Response("", { status: 500 });
    if (down) throw new Error("offline"); const { method, params } = JSON.parse(init.body), result = method === "eth_getCode" ? chain.code : chain[params[0].data];
    return new Response(JSON.stringify(result === undefined ? { error: { code: 3, message: "reverted" } } : { result }));
  };
  const ask = async (q, method = "GET") => { const r = await handler(new Request("https://site.test/api/swap?" + new URLSearchParams({ kind: "token", ...q }), { method })); return [r.status, await r.json()]; }, good = { chain: "8453", address: strange };
  chain = { code: "0x60", "0x06fdde03": str("New <b>Token</b>"), "0x95d89b41": str("NEW"), "0x313ce567": num(9) }; scan = { is_honeypot: "0", is_open_source: "1", buy_tax: "0", sell_tax: "0" };
  assert.deepEqual(await ask(good), [200, { address: strange, decimals: 9, symbol: "NEW", name: "New bToken/b", scan: { flags: [], buyTax: 0, sellTax: 0 } }]);
  assert.ok(asked.every((u) => u === config.chains[8453].rpc || u === `https://api.gopluslabs.io/api/v1/token_security/8453?contract_addresses=${strange}`));
  scan = null; chain = { code: "0x60", "0x95d89b41": ethers.encodeBytes32String("OLD"), "0x313ce567": num(18) }; assert.deepEqual(await ask(good), [200, { address: strange, decimals: 18, symbol: "OLD", name: "", scan: null }]);
  chain["0x95d89b41"] = "0x" + "ff".repeat(96); assert.equal((await ask(good))[1].symbol, "");
  for (const c of [{ code: "0x" }, { code: "0x60" }, { code: "0x60", "0x313ce567": num(255) }]) { chain = c; assert.deepEqual(await ask(good), [200, { error: "not_token" }]); }
  down = true; assert.deepEqual(await ask(good), [502, { error: "upstream" }]); asked = [];
  for (const bad of [{ chain: "1" }, { chain: "__proto__" }, { address: "0x12" }, { address: "ETH" }]) assert.equal((await ask({ ...good, ...bad }))[0], 400); assert.equal((await ask(good, "POST"))[0], 405); assert.equal(asked.length, 0);
});
