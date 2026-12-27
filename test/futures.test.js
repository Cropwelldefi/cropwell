// The futures page's rules: signatures against Hyperliquid's own SDK, number formats, estimates and the country check. No network is used.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const ethers = require("../protocol/node_modules/ethers"), config = require("../site/js/mainnet-config.js"), H = require("../site/js/mainnet-hl.js"), known = require("./futures-vectors.json");
const bytes = (b64) => ethers.hexlify(Buffer.from(b64, "base64")), wallet = new ethers.Wallet("0x" + "01".repeat(32));

test("orders, cancels and leverage are signed exactly as Hyperliquid's SDK signs them", async () => {
  assert.equal(known.l1.length, 10);
  for (const x of known.l1) {
    assert.equal(H.hash(ethers, x.action, x.nonce, x.expiresAfter), bytes(x.hash));
    assert.equal(await wallet.signTypedData(...H.orderData(ethers, x.net, x.action, x.nonce, x.expiresAfter)), bytes(x.signature));
  }
});
test("approvals and withdrawals by the wallet are signed exactly as Hyperliquid's SDK signs them", async () => {
  const { action, signature } = known.fee, mine = H.feeAction("Mainnet", 421614, config.fee.recipient, 50, action.nonce);
  assert.deepEqual(mine, action); assert.equal(await wallet.signTypedData(...H.plainData(mine)), bytes(signature));
  const key = H.keyAction("Mainnet", 421614, "0x" + "11".repeat(20), config.perps.keyName, 1767398400000, known.key.action.nonce);
  assert.deepEqual(key, known.key.action); assert.equal(await wallet.signTypedData(...H.plainData(key)), bytes(known.key.signature));
  const out = H.withdrawAction("Mainnet", 421614, config.fee.recipient, "14.98", known.withdraw.action.time);
  assert.deepEqual(out, known.withdraw.action); assert.equal(await wallet.signTypedData(...H.plainData(out)), bytes(known.withdraw.signature));
});
test("the page builds the same actions as the SDK", () => {
  const [entry, sell, bracket, cancel, lev] = known.l1.filter((x) => x.net === "Mainnet").map((x) => x.action), same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
  same(H.place([H.order({ asset: 0, buy: true, px: "97000", sz: "0.001", tif: "Ioc", cloid: entry.orders[0].c })]), entry);
  same(H.place([H.order({ asset: 1, buy: false, px: "3456.7", sz: "1.25" })], { b: config.fee.recipient, f: 50 }), sell);
  same(H.place([H.order({ asset: 200, buy: true, px: "0.012345", sz: "100000", tif: "Alo" }), H.trigger({ asset: 200, buy: false, at: 0.015, sz: "100000", kind: "tp", szDecimals: 0 }), H.trigger({ asset: 200, buy: false, at: 0.01, sz: "100000", kind: "sl", szDecimals: 0 })]), bracket);
  same(H.cancel(70000, 77738308123), cancel); same(H.leverage(130, 3), lev);
});
test("prices and sizes follow Hyperliquid's limits", () => {
  for (const [n, d, want] of [[97123.4, 5, "97123"], [123456.7, 5, "123457"], [3456.789, 4, "3456.8"], [0.0123456, 0, "0.012346"], [0.0123456, 2, "0.0123"], [1, 0, "1"], [100, 2, "100"], [0.00000001, 2, null], [NaN, 2, null], [-1, 2, null]]) assert.equal(H.price(n, d), want, `price ${n}`);
  for (const [n, d, want] of [[0.29, 2, "0.29"], [0.299, 2, "0.29"], [1.999999, 0, "1"], [0.001, 5, "0.001"], [0.4, 0, null], [1200, 0, "1200"], [0, 2, null]]) assert.equal(H.size(n, d), want, `size ${n}`);
});
test("a fraction or a negative number is never signed", () => { for (const x of [0.5, -1, NaN, 2 ** 60, null, undefined]) assert.throws(() => H.pack(x)); });
test("the average fill walks the book, and says when it is too thin", () => {
  const book = [{ px: "100", sz: "1" }, { px: "102", sz: "1" }];
  assert.equal(H.fill(book, 1), 100); assert.equal(H.fill(book, 2), 101); assert.equal(H.fill(book, 3), null); assert.equal(H.fill([], 1), null);
});
test("the liquidation estimate leaves exactly the maintenance margin", () => {
  for (const buy of [true, false]) for (const times of [1, 2, 10, 40]) {
    const px = 100, at = H.liquidation({ buy, px, times, max: 40 }), left = px / times + (buy ? at - px : px - at);
    if (at) assert.ok(Math.abs(left - at / 80) < 1e-9, `${buy} ${times}`); else assert.ok(buy && times === 1);
  }
  const coin = { marginTableId: 5, maxLeverage: 40 }, tables = [[5, { marginTiers: [{ lowerBound: "0.0", maxLeverage: 40 }, { lowerBound: "150000000.0", maxLeverage: 20 }] }]];
  assert.equal(H.tierMax(coin, tables, 1000), 40); assert.equal(H.tierMax(coin, tables, 2e8), 20); assert.equal(H.tierMax({ marginTableId: 3, maxLeverage: 3 }, [], 1), 3);
});
test("what can be withdrawn depends on the kind of account", () => {
  const perps = { withdrawable: "12.5" }, spot = { balances: [{ coin: "HYPE", total: "9", hold: "0" }, { coin: "USDC", total: "20.0", hold: "6.5" }] };
  for (const mode of ["default", "disabled"]) assert.equal(H.withdrawable(mode, perps, spot), 12.5); for (const mode of ["unifiedAccount", "portfolioMargin"]) assert.equal(H.withdrawable(mode, perps, spot), 13.5);
  assert.equal(H.withdrawable("unifiedAccount", perps, { balances: [] }), 0); assert.equal(H.withdrawable("default", {}, spot), 0);
});
test("unsafe orders are stopped", () => {
  const ok = { buy: true, px: 100, usd: 100, times: 5, max: 10, free: 20 }, why = (x) => H.problem({ ...ok, ...x });
  assert.equal(why({}), null);
  for (const [x, want] of [[{ px: null }, "price"], [{ usd: 9.99 }, "small"], [{ times: 11 }, "leverage"], [{ times: 1.5 }, "leverage"], [{ free: 19 }, "funds"], [{ tp: 99 }, "tp"], [{ sl: 101 }, "sl"], [{ sl: 80, liq: 82 }, "sl_late"], [{ buy: false, tp: 101 }, "tp"], [{ buy: false, sl: 99 }, "sl"], [{ buy: false, sl: 120, liq: 118 }, "sl_late"]]) assert.equal(why(x), want, JSON.stringify(x));
  assert.equal(why({ reduce: true, free: 0, times: null }), null);
});
test("a refused order inside an ok answer counts as refused", () => {
  const say = (statuses) => H.outcome({ status: "ok", response: { type: "order", data: { statuses } } });
  assert.ok(say([{ error: "Insufficient margin" }])[0].error); assert.ok(say([{ resting: { oid: 1 } }])[0].resting); assert.equal(say(["waitingForFill"])[0].waiting, "waitingForFill");
  assert.equal(H.outcome({ status: "err", response: "no account" })[0].error, "no account"); assert.ok(H.outcome(null)[0].error); assert.ok(H.outcome({ status: "ok", response: { type: "default" } })[0].done);
});
test("the owner's fee and Hyperliquid's own limits", () => {
  assert.equal(config.perps.feeTenthBps, 50); assert.ok(config.perps.feeTenthBps <= 100); assert.equal(config.perps.minBuilderUsd, 100);
  const csp = fs.readFileSync(path.join(__dirname, "../site/_headers"), "utf8"); for (const u of [config.perps.http, "wss://api.hyperliquid.xyz"]) assert.ok(csp.includes(u + " ") || csp.includes(u + ";")); assert.equal(config.perps.keyDays, 7);
});
test("closed where Hyperliquid or the law excludes it, and where the place is unknown", async () => {
  const { region, default: serve } = await import("../netlify/functions/swap.mjs"), at = (c, s) => region({ country: { code: c }, subdivision: { code: s } }).futures;
  for (const [c, s] of [["US", "NY"], ["PR"], ["CA", "ON"], ["IR"], ["KP"], ["UA", "43"], ["GB", "ENG"], ["CN"]]) assert.equal(at(c, s), false, c);
  for (const [c, s] of [["CA", "BC"], ["ID"], ["SG"], ["UA", "30"]]) assert.equal(at(c, s), true, c);
  const r = await serve(new Request("http://x/api/swap?kind=region"), {}); assert.deepEqual(await r.json(), { futures: false, known: false });
});
test("every signature, every key and everything sent sits behind the one switch", () => {
  const page = fs.readFileSync(path.join(__dirname, "../site/js/mainnet-futures.js"), "utf8"), parts = page.split(/\n  (?=(?:async )?function |const )/), risky = /createRandom|new ethers\.Wallet|signTypedData|"\/exchange"/;
  assert.equal(typeof config.perps.open, "boolean"); const found = parts.filter((p) => risky.test(p)); assert.equal(found.length, 4);
  for (const p of found) { const at = p.indexOf("gate();"); assert.ok(at > 0 && at < p.search(risky), "no check before: " + p.slice(0, 60)); }
  assert.match(page, /const gate = \(\) => \{ if \(X\.open !== true\) throw /);
});
