// Mainnet swaps: the server function's rules, and the checks a quote must pass before signing. No network is used.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const ethers = require("../protocol/node_modules/ethers"), config = require("../site/js/mainnet-config.js"), V = require("../site/js/mainnet-verify.js");
const base = config.chains[8453].tokens, taker = "0x1111111111111111111111111111111111111111", settler = "0x2222222222222222222222222222222222222222", evil = "0x3333333333333333333333333333333333333333";
const settle = new ethers.Interface([V.EXECUTE]), hold = new ethers.Interface([V.EXEC]), low = (a) => a.toLowerCase();

test("addresses have valid checksums and the fee is the approved one", () => {
  assert.deepEqual(config.fee, { bps: 25, recipient: "0x66AF252533137b17621153fAB4761d419019ABb2" });
  assert.deepEqual(config.holderTiers, [[5_000_000, 12.5], [1_000_000, 15], [100_000, 20]]);
  for (const a of [config.fee.recipient, config.allowanceHolder, config.settlerRegistry, ...Object.values(config.chains).flatMap((c) => Object.values(c.tokens).map((t) => t.address))]) assert.equal(ethers.getAddress(low(a)), a);
  assert.deepEqual(Object.keys(config.chains).sort(), ["4663", "8453"]);
  assert.ok(!config.pairOk("ETH", "WETH") && !config.pairOk("ETH", "ETH") && config.pairOk("ETH", "USDC"));
});

function sample({ from = "USDC", to = "ETH", amount = 100_000_000n, direct = false, ...o } = {}) {
  const sell = base[from].address, buy = base[to].address, native = from === "ETH", out = 1_000_000n, min = 995_000n;
  const data = settle.encodeFunctionData("execute", [[o.recipient || taker, o.payToken || buy, o.contractMin ?? min], [ethers.concat(["0x12345678", o.feeTo || config.fee.recipient])], ethers.ZeroHash]);
  const tx = direct ? { to: o.target || settler, data } : { to: o.target || config.allowanceHolder, data: hold.encodeFunctionData("exec", [o.operator || settler, native ? ethers.ZeroAddress : o.token || sell, native ? 0n : o.take ?? amount, settler, data]) };
  return { want: { sell, buy, amount, slippageBps: 50, taker }, quote: { sellToken: low(sell), buyToken: low(buy), sellAmount: String(amount), ...(o.feeBps != null && { feeBps: o.feeBps }), buyAmount: String(out), minBuyAmount: String(o.min ?? min),
    fees: { integratorFee: o.noFee ? null : { amount: String(o.fee ?? amount * 25n / 10000n), token: low(sell) } }, transaction: { ...tx, value: String(o.value ?? (native ? amount : 0n)) } } };
}
const check = (o) => V.checkQuote({ ethers, config, ...sample(o) });

test("honest quotes pass", () => {
  assert.equal(low(check().settler), settler);
  assert.equal(low(check({ from: "ETH", to: "USDC" }).settler), settler);
  assert.equal(low(check({ feeBps: 12.5, fee: 125_000n }).settler), settler);
  assert.equal(low(check({ from: "ETH", to: "USDC", direct: true }).settler), settler);
});
for (const [name, o] of Object.entries({
  "pays another address": { recipient: evil }, "pays another token": { payToken: base.USDT.address }, "contract minimum below the screen": { contractMin: 1n }, "shown minimum beyond slippage": { min: 900_000n, contractMin: 900_000n },
  "calls an unknown contract": { target: evil }, "sells another token": { token: base.cbBTC.address }, "takes more than entered": { take: 100_000_001n }, "operator is not the target": { operator: evil }, "asks for ETH in a token sale": { value: 1n },
  "sends more ETH than entered": { from: "ETH", to: "USDC", value: 100_000_001n }, "fee above the stated one": { fee: 260_000n }, "fee above the holder rate it states": { feeBps: 12.5, fee: 126_000n }, "a fee rate that is not published": { feeBps: 17, fee: 170_000n }, "a fee rate above the normal one": { feeBps: 900, fee: 9_000_000n }, "fee missing": { noFee: true }, "fee to someone else": { feeTo: evil }, "approval target called without a wrapper": { direct: true },
})) test(`refused: ${name}`, () => assert.throws(() => check(o), { code: "UNSAFE_QUOTE" }));

test("selling a pasted token: the fee is in the received token and capped there too", () => {
  const { want, quote } = sample(), fee = (amount, token = want.buy) => V.checkQuote({ ethers, config, want: { ...want, feeToken: want.buy }, quote: { ...quote, fees: { integratorFee: { amount: String(amount), token }, zeroExFee: null } } });
  assert.equal(low(fee(2_506n).settler), settler);   // 0.25% of 1,002,506 before the fee
  // Real figures from 0x on 26 December 2026, 24 wei above the exact share because of its rounding.
  const real = (extra) => { const q = { ...quote, buyAmount: "1105310451423120", minBuyAmount: "1099783899166004", fees: { integratorFee: { amount: String(2774373623074n + extra), token: want.buy }, zeroExFee: { amount: "1664624173845", token: want.buy } } };
    q.transaction = sample({ min: 995_000n, contractMin: 1099783899166004n }).quote.transaction; return V.checkQuote({ ethers, config, want: { ...want, feeToken: want.buy }, quote: q }); };
  if (config.fee.bps === 25) { assert.equal(low(real(0n).settler), settler); assert.throws(() => real(5_000_000n), { code: "UNSAFE_QUOTE" }); }
  for (const [amount, token] of [[2_600n], [2_500n, want.sell]]) assert.throws(() => fee(amount, token), { code: "UNSAFE_QUOTE" });
});

test("only contracts in 0x's registry are genuine", async () => {
  const abi = new ethers.Interface(["function ownerOf(uint256) view returns (address)", "function prev(uint128) view returns (address)"]), previous = "0x4444444444444444444444444444444444444444";
  const provider = { call: async (t) => { assert.equal(t.to, config.settlerRegistry); return t.data.startsWith(abi.getFunction("ownerOf").selector) ? abi.encodeFunctionResult("ownerOf", [settler]) : abi.encodeFunctionResult("prev", [previous]); } };
  for (const [a, ok] of [[settler, true], [previous, true], [evil, false]]) assert.equal(await V.isGenuine({ ethers, config, provider, settler: a }), ok);
});

test("server function: fixed fee, hidden key, strict input", async (t) => {
  const { default: handler } = await import("../netlify/functions/swap.mjs"), real = globalThis.fetch, asked = [], KEY = "test-value"; let answer = { liquidityAvailable: true, buyAmount: "5", secretField: KEY }, status = 200;
  globalThis.fetch = async (url, init) => { asked.push([new URL(url), init]); return new Response(JSON.stringify(answer), { status }); };
  t.after(() => { globalThis.fetch = real; delete process.env.ZEROX_API_KEY; });
  const call = async (o, method = "GET") => { const r = await handler(new Request("https://site.test/api/swap?" + new URLSearchParams(o), { method })); return [r.status, await r.json()]; };
  const good = { kind: "quote", chain: "8453", from: "ETH", to: "USDC", amount: "1000000", slip: "50", taker };
  delete process.env.ZEROX_API_KEY;
  assert.deepEqual(await call({ kind: "status" }), [200, { ready: false }]); assert.equal((await call(good))[0], 503);
  process.env.ZEROX_API_KEY = KEY;
  assert.deepEqual(await call({ kind: "status" }), [200, { ready: true }]);
  const [code, body] = await call({ ...good, swapFeeRecipient: evil, swapFeeBps: "900" }); assert.equal(code, 200); assert.ok(!JSON.stringify(body).includes(KEY));
  const [url, init] = asked[0], q = Object.fromEntries(url.searchParams);
  assert.equal(url.host, "api.0x.org"); assert.equal(init.headers["0x-api-key"], KEY); assert.ok(!url.href.includes(KEY));
  assert.deepEqual([q.swapFeeBps, q.swapFeeRecipient, q.swapFeeToken, q.slippagePpm], ["25", config.fee.recipient, config.native, "5000"]);
  for (const bad of [{ chain: "1" }, { chain: "__proto__" }, { from: "CWELL" }, { to: "constructor" }, { to: "WETH" }, { amount: "-1" }, { amount: "1e9" }, { amount: "0" }, { slip: "5000" }, { taker: "" }, { taker: "0x12" }, { kind: "x" }, { to: evil, from: settler }, { to: evil + "0" }, { to: low(base.USDC.address), from: "ETH" }]) assert.equal((await call({ ...good, ...bad }))[0], 400, JSON.stringify(bad));
  assert.equal((await call(good, "POST"))[0], 405); assert.equal(asked.length, 1, "bad input never reaches 0x");
  answer = { liquidityAvailable: true, buyAmount: "5", tokenMetadata: { buyToken: { buyTaxBps: "300", sellTaxBps: null }, sellToken: { buyTaxBps: 0, sellTaxBps: "0" } } };
  for (const [from, to, feeIn] of [["ETH", evil, config.native], [evil, "ETH", config.native], [evil, "USDC", base.USDC.address]]) {
    const [status, x] = await call({ ...good, from, to }), p = asked.at(-1)[0].searchParams; assert.equal(status, 200); assert.deepEqual(x.tax, { from: 0, to: 300 });
    assert.deepEqual([p.get("swapFeeToken"), p.get("swapFeeBps"), p.get("swapFeeRecipient")], [feeIn, "25", config.fee.recipient]);
  }
  answer = { liquidityAvailable: false }; assert.deepEqual(await call(good), [200, { error: "no_liquidity" }]);
  const quiet = console.error; console.error = () => {}; answer = { name: "X", message: KEY }; status = 401; assert.deepEqual(await call(good), [502, { error: "upstream" }]); console.error = quiet;
});

test("CWELL holders pay less, and only once the token exists", async (t) => {
  const { default: handler } = await import("../netlify/functions/swap.mjs"), { default: token } = await import("../src/token.json", { with: { type: "json" } }), real = globalThis.fetch, was = token.address, log = console.error, CWELL = "0x5555555555555555555555555555555555555555";
  let held = 0n, reads = [], asked = [], broken = null;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://api.0x.org")) { asked.push(new URL(url).searchParams); return Response.json({ liquidityAvailable: true }); }
    reads.push([String(url), JSON.parse(init.body).params[0]]); if (broken) return broken();
    return Response.json({ result: "0x" + held.toString(16).padStart(64, "0") });
  };
  console.error = () => {}; process.env.ZEROX_API_KEY = "test-value";
  t.after(() => { globalThis.fetch = real; token.address = was; console.error = log; delete process.env.ZEROX_API_KEY; });
  const fee = async (o = {}) => { const x = await (await handler(new Request("https://site.test/api/swap?" + new URLSearchParams({ kind: "quote", chain: "8453", from: "ETH", to: "USDC", amount: "1000000", slip: "50", taker, ...o })))).json(); const p = asked.at(-1); assert.equal(p.get("swapFeePpm") ? p.get("swapFeePpm") / 100 : Number(p.get("swapFeeBps")), x.feeBps); assert.ok(!(p.has("swapFeePpm") && p.has("swapFeeBps"))); return x.feeBps; };
  const one = 10n ** 18n; held = 5_000_000n * one;
  token.address = ""; assert.equal(await fee(), 25); assert.equal(reads.length, 0, "nothing is read while there is no token");
  token.address = CWELL;
  for (const [h, want] of [[0n, 25], [100_000n * one - 1n, 25], [100_000n * one, 20], [1_000_000n * one - 1n, 20], [1_000_000n * one, 15], [5_000_000n * one, 12.5], [10n ** 27n, 12.5]]) { held = h; assert.equal(await fee(), want, String(h)); }
  // Read on Robinhood Chain for this wallet, although the swap is on Base.
  assert.deepEqual(reads[0], [config.chains[4663].rpc, { to: CWELL, data: "0x70a08231" + taker.slice(2).padStart(64, "0") }]);
  assert.equal(await fee({ from: evil, to: "ETH" }), 12.5, "the rate also applies when a pasted token is sold");
  assert.equal(await fee({ kind: "price" }), 12.5); assert.equal(asked.at(-1).get("taker"), null, "a price does not pass the wallet on to 0x");
  for (const b of [() => { throw new Error("down"); }, () => Response.json({ error: { message: "x" } }), () => Response.json({ result: "0x" }), () => new Response("<html>")]) { broken = b; assert.equal(await fee(), 25, "an unreadable balance means the normal fee"); }
});


test("the public site holds no practice app and none of Cropwell's own contracts", () => {
  const site = path.join(__dirname, "../site"), files = fs.readdirSync(site, { recursive: true }).filter((f) => /\.(js|html|json|css)$/.test(f) || f === "_headers");
  assert.ok(files.includes("index.html") && files.includes(path.join("js", "mainnet.js")));
  for (const f of files.filter((f) => !f.startsWith("vendor"))) assert.doesNotMatch(fs.readFileSync(path.join(site, f), "utf8"), /practice app|sandbox|testnet|sepolia|ARTIFACTS|\b(46630|84532)\b|练习|沙盒|测试网/i, f);
  assert.deepEqual(files.filter((f) => f.startsWith("vendor")), [path.join("vendor", "ethers.js")]);
});

test("the owner's signing page is taken out of releases", () => {
  const release = fs.readFileSync(path.join(__dirname, "../netlify.toml"), "utf8").split("[context.production]")[1] || "";
  assert.match(release.trim().split("\n")[0], /node --test test\/\*\.test\.js && rm -rf site\/owner"$/);
});
