// The bridge: the checks a quote must pass before signing, and the server part's rules. No network is used.
// bridge-quotes.json holds real 0x quotes for a made-up address, fetched on 26 December 2026 with a 1% project fee, so they are checked against that fee.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const ethers = require("../protocol/node_modules/ethers"), config = require("../site/js/mainnet-config.js"), B = require("../site/js/mainnet-route.js"), V = require("../site/js/mainnet-verify.js"), quotes = require("./bridge-quotes.json");
const taker = "0x1111111111111111111111111111111111111111", evil = "0x3333333333333333333333333333333333333333", exec = new ethers.Interface([B.EXEC]), set = new ethers.Interface(B.SETTLER), pay = new ethers.Interface(B.PAY), dep = new ethers.Interface(B.DEPOSIT);
const fee = (bps) => ({ ...config, bridge: { ...config.bridge, fee: { bps } } });
const OTHER = { 8453: { dest: "4663", ETH: "ETH", USDC: "USDG" }, 4663: { dest: "8453", ETH: "ETH", USDG: "USDC" } }, SOL = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", SOLANA = "999999999991";
const want = (k) => ({ chain: k.split("-")[0], from: k.split("-")[1], dest: OTHER[k.split("-")[0]].dest, to: OTHER[k.split("-")[0]][k.split("-")[1]], amount: BigInt(quotes[k].sellAmount), taker }), check = (k, quote = quotes[k], w = {}) => B.checkRoute({ ethers, config: fee(100), want: { ...want(k), ...w }, quote });

test("bridge settings: valid addresses, one coin per network, a price feed for every kind", () => {
  assert.equal(config.bridge.fee.bps, 50); assert.equal(config.fee.bps, 25); assert.equal(ethers.getAddress(config.bridge.depository.toLowerCase()), config.bridge.depository);
  for (const id of Object.keys(config.chains)) assert.ok(config.bridge.nets[id], "networks of the other pages are here too");
  for (const [id, n] of Object.entries(config.bridge.nets)) {
    assert.ok(/^\d+$/.test(id) && n.name && /^https:/.test(n.scan)); const list = Object.entries(n.tokens), native = list.filter(([, t]) => t.address === config.native);
    if (n.solana) for (const [, t] of list) assert.match(t.address, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
    else { assert.equal(native.length, 1); assert.equal(B.coin(n), native[0][0]); assert.ok(Number(n.keep) > 0 && /^https:/.test(n.rpc)); for (const [, t] of list) assert.equal(ethers.getAddress(t.address.toLowerCase()), t.address); }
    for (const [, t] of list) assert.ok(t.kind === "USD" || ethers.isAddress(config.bridge.feeds[t.kind]));
    if (config.chains[id]) for (const [k, t] of list) assert.equal(config.chains[id].tokens[k].address, t.address);
  }
});

test("pairs: any two networks, never from Solana, never the same network", () => {
  const p = (chain, from, dest, to) => B.plan(config, { chain, from, dest, to });
  assert.ok(p("1", "USDT", "56", "BNB") && p("56", "BNB", SOLANA, "SOL")); assert.equal(p(SOLANA, "SOL", "1", "ETH"), null); assert.equal(p("1", "ETH", "1", "USDC"), null);
  assert.equal(p("8453", "cbBTC", "1", "ETH"), null); assert.equal(p("__proto__", "ETH", "1", "ETH"), null); assert.equal(p("1", "constructor", "56", "BNB"), null);
  assert.deepEqual([B.match(config, "8453", "ETH", "1"), B.match(config, "8453", "USDC", "4663"), B.match(config, "56", "BNB", "8453"), B.match(config, "8453", "ETH", SOLANA)], ["ETH", "USDG", "USDC", "USDC"]);
});

test("the cost between different kinds of assets needs both prices", () => {
  const eth = { kind: "ETH", dec: 18 }, sol = { kind: "SOL", dec: 9 };
  assert.ok(Math.abs(B.costPct(10n ** 18n, 19n * 10n ** 9n, eth, sol, { from: 3000, to: 150 }) - 5) < 1e-9); assert.ok(Number.isNaN(B.costPct(1n, 1n, eth, sol))); assert.ok(Number.isNaN(B.costPct(1n, 1n, eth, sol, { from: 0, to: 1 })));
  // Without prices, such a quote is refused.
  const k = "8453-ETH", c = fee(100), q = { ...quotes[k], buyToken: config.bridge.nets[4663].tokens.USDG.address, buyAmount: "100000000", minBuyAmount: "99900000" }, w = { ...want(k), to: "USDG" };
  assert.throws(() => B.checkRoute({ ethers, config: c, want: w, quote: q }), { why: "too expensive" });
});

test("Solana addresses: real wallets pass; program accounts, wrong lengths and other networks' addresses do not", () => {
  const { generateKeyPairSync } = require("node:crypto"), AZ = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const text = (b) => { let n = BigInt("0x" + b.toString("hex")), s = ""; for (; n; n /= 58n) s = AZ[Number(n % 58n)] + s; for (const x of b) { if (x) break; s = "1" + s; } return s; };
  for (let i = 0; i < 25; i++) assert.ok(B.isSolana(text(generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" }).subarray(-32))));
  assert.ok(B.isSolana(SOL)); for (const bad of ["", taker, SOL + "1", SOL.replace("K", "0"), " " + SOL, null, "1".repeat(33), "z".repeat(44)]) assert.ok(!B.isSolana(bad), String(bad));
  // Not on the curve, so nobody holds a key for it: 32 bytes that encode y = 2.
  assert.ok(!B.isSolana(text(Buffer.from("02" + "00".repeat(31), "hex"))));
});

test("real quotes pass, in both directions and for both kinds of asset", () => {
  assert.equal(Object.keys(quotes).length, 4);
  for (const k of Object.keys(quotes)) { const x = check(k); assert.ok(ethers.isAddress(x.settler) && x.zeroEx && x.min <= x.out); }
});

// Takes a real quote apart, lets `edit` change it, and puts it back together.
function forged(k, edit) {
  const q = structuredClone(quotes[k]), e = exec.decodeFunctionData("exec", q.transaction.data), s = set.decodeFunctionData("execute", e.data), x = { q, operator: e.operator, token: e.token, amount: e.amount, target: e.target, steps: [...s.actions] };
  edit(x); x.q.transaction.data = exec.encodeFunctionData("exec", [x.operator, x.token, x.amount, x.target, set.encodeFunctionData("execute", [x.steps, s.zid])]); return x.q;
}
const basic = (...a) => set.encodeFunctionData("BASIC", a), open = (d) => [...set.decodeFunctionData("BASIC", d)], change = (i, f) => (x) => { const at = i < 0 ? x.steps.length + i : i, a = open(x.steps[at]); f(a, x); x.steps[at] = basic(...a); };
const ETH = "8453-ETH", USDC = "8453-USDC", usdc = config.chains[8453].tokens.USDC.address, id = ethers.ZeroHash;
test("taking a quote apart and putting it back changes nothing", () => { for (const k of Object.keys(quotes)) assert.equal(check(k, forged(k, () => {})).out, BigInt(quotes[k].buyAmount)); });
for (const [name, k, edit] of [
  ["fee to someone else", ETH, change(0, (a) => { a[2] = evil; })], ["fee to someone else, token", USDC, change(1, (a) => { a[4] = pay.encodeFunctionData("transfer", [evil, 0n]); })],
  ["fee above the stated one", ETH, change(0, (a) => { a[1] = 20000n; })], ["fee taken twice", ETH, (x) => x.steps.unshift(x.steps[0])], ["fee missing", ETH, (x) => x.steps.shift()],
  ["a large second fee", ETH, change(1, (a) => { a[1] = 50000n; })], ["a third fee", ETH, (x) => x.steps.splice(1, 0, x.steps[1])], ["a fee step that calls something", ETH, change(1, (a) => { a[4] = "0x12345678"; })],
  ["deposit into another contract", ETH, change(-1, (a) => { a[2] = evil; })], ["deposit in another name", ETH, change(-1, (a) => { a[4] = dep.encodeFunctionData("depositNative", [evil, id]) + "00".repeat(32); })],
  ["token deposit in another name", USDC, change(-1, (a) => { a[4] = dep.encodeFunctionData("depositErc20", [evil, usdc, 1n, id]); })], ["only part is deposited", ETH, change(-1, (a) => { a[1] = 900000n; })],
  ["unknown call to the deposit contract", ETH, change(-1, (a) => { a[4] = "0x12345678"; })], ["amount written to another place", USDC, change(-1, (a) => { a[3] = 36n; })],
  ["an unknown step", ETH, (x) => x.steps.unshift("0x12345678")], ["no steps", ETH, (x) => { x.steps = []; }], ["tokens pulled to someone else", USDC, (x) => { const t = set.decodeFunctionData("TRANSFER_FROM", x.steps[0]); x.steps[0] = set.encodeFunctionData("TRANSFER_FROM", [evil, t.permit, t.sig]); }],
  ["takes more than entered", USDC, (x) => { x.amount += 1n; }], ["sends more ETH than entered", ETH, (x) => { x.q.transaction.value = String(BigInt(x.q.transaction.value) + 1n); }], ["asks for ETH in a token transfer", USDC, (x) => { x.q.transaction.value = "1"; }],
  ["unknown contract", ETH, (x) => { x.q.transaction.to = evil; }], ["operator is not the target", ETH, (x) => { x.operator = evil; }], ["another token arrives", ETH, (x) => { x.q.buyToken = evil; }], ["another network", ETH, (x) => { x.q.destinationChainId = 1; }],
  ["the minimum is too low", ETH, (x) => { x.q.minBuyAmount = "1"; }], ["too expensive", ETH, (x) => { x.q.buyAmount = "9000000000000000"; x.q.minBuyAmount = "8990000000000000"; }],
]) test(`bridge quote refused: ${name}`, () => assert.throws(() => check(k, forged(k, edit)), { code: "UNSAFE_QUOTE" }));
test("bridge quote refused: made for another wallet or amount", () => { assert.throws(() => check(ETH, quotes[ETH], { taker: evil }), { code: "UNSAFE_QUOTE" }); assert.throws(() => check(ETH, quotes[ETH], { amount: 1n }), { code: "UNSAFE_QUOTE" }); });

test("the minimum may be lower by the slippage of two swaps and a little more", () => {
  const q = quotes[ETH], low = (n) => ({ ...q, minBuyAmount: String(BigInt(q.buyAmount) * n / 100000n) });
  assert.ok(check(ETH, low(98976n))); assert.throws(() => check(ETH, low(98700n)), { why: "the minimum is too low" });
});

// Real transactions with a swap on the way, from 27 December 2026, at the 0.5% fee. The outer call was put back together from its steps.
const swaps = require("./bridge-swap-quotes.json"), inner = new ethers.Interface([B.SWAP]);
const swapWant = (k) => { const [chain, from, dest, to] = k.split("-"); return { chain, from, dest, to, amount: BigInt(swaps[k].sellAmount), taker }; }, swapCheck = (k, quote = swaps[k]) => B.checkRoute({ ethers, config, want: swapWant(k), quote });
// Changes the swap step, or what is inside it.
function swapForged(k, edit) {
  const q = structuredClone(swaps[k]), e = exec.decodeFunctionData("exec", q.transaction.data), s = set.decodeFunctionData("execute", e.data), steps = [...s.actions], w = set.decodeFunctionData("SETTLER_SWAP", steps.at(-2)), i = inner.decodeFunctionData("execute", w.data);
  const x = { q, steps, token: w.token, amount: w.amount, settler: w.settler, recipient: i.slippage.recipient, buys: i.slippage.buyToken, min: i.slippage.minAmountOut }; edit(x);
  if (!x.keep) steps[steps.length - 2] = set.encodeFunctionData("SETTLER_SWAP", [x.token, x.amount, x.settler, inner.encodeFunctionData("execute", [[x.recipient, x.buys, x.min], [...i.actions], i.zid])]);
  q.transaction.data = exec.encodeFunctionData("exec", [e.operator, e.token, e.amount, e.target, set.encodeFunctionData("execute", [steps, s.zid])]); return q;
}
test("real quotes with a swap on the way pass, and name the contract that swaps", () => { for (const k of Object.keys(swaps)) { assert.ok(ethers.isAddress(swapCheck(k).swapper), k); assert.ok(swapCheck(k, swapForged(k, () => {})).settler); } assert.equal(check(ETH).swapper, null); });
const BNB = "1-ETH-56-BNB", UNI = "130-ETH-8453-ETH";
for (const [name, k, edit] of [
  ["pays someone else", BNB, (x) => { x.recipient = evil; }], ["buys another token", BNB, (x) => { x.buys = evil; }], ["no minimum", BNB, (x) => { x.min = 0n; }], ["a low minimum", BNB, (x) => { x.min = x.min * 9n / 10n; }], ["a low minimum between equal assets", UNI, (x) => { x.min = x.min * 9n / 10n; }],
  ["swaps only a part", BNB, (x) => { x.amount = x.amount / 2n; }], ["swaps another token", BNB, (x) => { x.token = usdc; }], ["two swaps", BNB, (x) => { x.keep = true; x.steps.splice(-1, 0, x.steps.at(-2)); }], ["not a swap call", BNB, (x) => { x.keep = true; x.steps[x.steps.length - 2] = set.encodeFunctionData("SETTLER_SWAP", [x.token, x.amount, x.settler, "0x12345678"]); }],
  ["no prices", BNB, (x) => { delete x.q.usd; }], ["no prices between equal assets", UNI, (x) => { delete x.q.usd; }],
  ["deposit of another token", BNB, (x) => { const a = open(x.steps.at(-1)); a[4] = dep.encodeFunctionData("depositErc20", [taker, evil, 1n, id]); x.steps[x.steps.length - 1] = basic(...a); }],
]) test(`bridge quote with a swap refused: ${name}`, () => assert.throws(() => swapCheck(k, swapForged(k, edit)), { code: "UNSAFE_QUOTE" }));

test("a quote with another project fee than the stated one is refused", () => { for (const bps of [25, 99, 101]) assert.throws(() => B.checkRoute({ ethers, config: fee(bps), want: want(ETH), quote: quotes[ETH] }), { code: "UNSAFE_QUOTE" }); });

test("contract wallets are stopped, ordinary and EIP-7702 accounts are not", () => { assert.ok(B.ordinary("0x") && B.ordinary("0xef0100" + "ab".repeat(20))); assert.ok(!B.ordinary("0x6080") && !B.ordinary("0xef0100")); });

test("the registry is asked for the bridge contract, not the swap contract", async () => {
  const abi = new ethers.Interface(["function ownerOf(uint256) view returns (address)"]), provider = { call: async (t) => abi.encodeFunctionResult("ownerOf", [t.data === abi.encodeFunctionData("ownerOf", [5]) ? evil : taker]) };
  assert.equal(await V.isGenuine({ ethers, config, provider, settler: evil, feature: B.FEATURE }), true); assert.equal(await V.isGenuine({ ethers, config, provider, settler: evil }), false);
});

test("server part: fixed fee, provider and receiver, hidden key, strict input", async (t) => {
  const { default: handler } = await import("../netlify/functions/swap.mjs"), real = globalThis.fetch, asked = [], KEY = "test-value", quiet = console.error; let answer, status = 200;
  globalThis.fetch = async (url, init) => { asked.push([new URL(url), init]); return new Response(JSON.stringify(answer), { status }); }; console.error = () => {};
  t.after(() => { globalThis.fetch = real; console.error = quiet; delete process.env.ZEROX_API_KEY; });
  const call = async (o) => { const r = await handler(new Request("https://site.test/api/swap?" + new URLSearchParams(o))); return [r.status, await r.json()]; };
  const good = { kind: "bridge-quote", chain: "8453", from: "USDC", dest: "4663", to: "USDG", amount: "50000000", taker }, f = quotes[USDC], full = { ...f, liquidityAvailable: true, secret: KEY, quotes: [{ ...f, estimatedTimeSeconds: 1, transaction: { details: f.transaction } }] };
  // The real key is present where Netlify builds.
  delete process.env.ZEROX_API_KEY; answer = full; assert.equal((await call(good))[0], 503); process.env.ZEROX_API_KEY = KEY;
  const [code, body] = await call({ ...good, destinationAddress: evil, feeRecipient: evil, feeBps: "900" }); assert.equal(code, 200); assert.ok(!JSON.stringify(body).includes(KEY)); check(USDC, body);
  const [url, init] = asked[0], q = Object.fromEntries(url.searchParams);
  assert.equal(url.host + url.pathname, "api.0x.org/cross-chain/quotes"); assert.equal(init.headers["0x-api-key"], KEY); assert.ok(!url.href.includes(KEY));
  assert.deepEqual([q.originChain, q.destinationChain, q.sellToken, q.buyToken, q.originAddress, q.feeBps, q.feeRecipient, q.includedBridges], ["8453", "4663", usdc, config.chains[4663].tokens.USDG.address, taker, "50", config.fee.recipient, "relay"]); assert.ok(!("destinationAddress" in q));
  const [, price] = await call({ ...good, kind: "bridge-price", taker: "" }); assert.ok(price.buyAmount && !price.transaction && !price.quoteId);
  const n = asked.length, hash = "0x" + "ab".repeat(32), s = { kind: "bridge-status", chain: "8453", hash, id: f.quoteId };
  for (const bad of [{ chain: "5" }, { chain: SOLANA }, { dest: "8453" }, { dest: "5" }, { to: "cbBTC" }, { recipient: SOL }, { recipient: evil }, { dest: SOLANA, to: "USDC" }, { dest: SOLANA, to: "USDC", recipient: evil }, { chain: "__proto__" }, { from: "cbBTC" }, { from: "constructor" }, { amount: "0" }, { amount: "1e9" }, { taker: "" }, { taker: "0x12" }, { kind: "bridge-x" }]) assert.equal((await call({ ...good, ...bad }))[0], 400, JSON.stringify(bad));
  for (const bad of [{ hash: "0x12" }, { id: "../quotes" }, { chain: "5" }]) assert.equal((await call({ ...s, ...bad }))[0], 400); assert.equal(asked.length, n, "bad input never reaches 0x");
  await call({ ...good, dest: SOLANA, to: "USDC", recipient: SOL }); assert.deepEqual(["destinationChain", "destinationAddress", "originAddress"].map((k) => asked.at(-1)[0].searchParams.get(k)), [SOLANA, SOL, taker]);
  const there = "0x" + "cd".repeat(32), tx = [{ chainId: 8453, txHash: hash }, { chainId: 4663, txHash: there }], state = async (a, st = 200) => { answer = a; status = st; return (await call(s))[1]; };
  assert.deepEqual(await state({ status: "bridge_filled", failure: null, transactions: tx }), { state: "done", hash: there }); assert.equal((await state({ status: "bridge_pending", failure: null, transactions: [] })).state, "waiting");
  assert.equal((await state({ status: "bridge_failed", failure: { status: "refund_succeeded" }, transactions: [] })).state, "refunded"); assert.equal((await state({ status: "bridge_failed", failure: { status: "failed" }, transactions: [] })).state, "stuck");
  assert.equal((await state({ name: "TRANSACTION_NOT_FOUND" }, 404)).state, "waiting"); assert.equal((await state({ name: "X", message: KEY }, 500)).error, "upstream");
  answer = { liquidityAvailable: false }; status = 200; assert.deepEqual(await call(good), [200, { error: "no_liquidity" }]);
});

test("links into wallet apps open the bridge page", () => assert.match(fs.readFileSync(path.join(__dirname, "../site/bridge/index.html"), "utf8"), /content="0; url=\/#bridge"/));

test("server part: looks a Solana address up, and prices different kinds of assets", async (t) => {
  const { default: handler } = await import("../netlify/functions/swap.mjs"), real = globalThis.fetch, quiet = console.error, word = (x) => BigInt(x).toString(16).padStart(64, "0"); let value, old = 0, quotesAsked = 0; process.env.ZEROX_API_KEY = "test-value"; console.error = () => {};
  t.after(() => { globalThis.fetch = real; console.error = quiet; delete process.env.ZEROX_API_KEY; });
  const f = quotes["8453-ETH"], now = () => Math.floor(Date.now() / 1000);
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("api.0x.org")) { quotesAsked++; return Response.json({ ...f, liquidityAvailable: true, quotes: [{ ...f }] }); }
    const { method, params } = JSON.parse(init.body); if (value === "down") throw new Error("down");
    if (method === "getAccountInfo") return Response.json({ result: { value } });
    return Response.json({ result: "0x" + [1, params[0].to === config.bridge.feeds.ETH ? 3000e8 : 150e8, now(), now() - old, 1].map(word).join("") });
  };
  const call = async (o) => { const r = await handler(new Request("https://site.test/api/swap?" + new URLSearchParams(o))); return [r.status, await r.json()]; }, account = async (v) => { value = v; return (await call({ kind: "bridge-account", address: SOL }))[1]; };
  const system = "11111111111111111111111111111111", token = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  assert.deepEqual(await account(null), { account: "new" }); assert.deepEqual(await account({ owner: system, executable: false, data: ["", "base64"] }), { account: "wallet" });
  assert.deepEqual(await account({ owner: token, executable: false, data: ["AA==", "base64"] }), { account: "other" }); assert.deepEqual(await account({ owner: system, executable: false, data: ["AA==", "base64"] }), { account: "other" });
  assert.deepEqual(await account("down"), { error: "upstream" }); assert.equal((await call({ kind: "bridge-account", address: taker }))[0], 400);
  const ask = { kind: "bridge-price", chain: "8453", from: "ETH", dest: SOLANA, to: "SOL", amount: "1000" };
  old = 27 * 3600; value = null; assert.deepEqual(await call(ask), [502, { error: "upstream" }]);
  old = 60; assert.deepEqual((await call(ask))[1].usd, { from: 3000, to: 150 }); assert.ok(quotesAsked > 0);
});
