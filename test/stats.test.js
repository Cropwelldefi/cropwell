const test = require("node:test"), assert = require("node:assert"), live = require("../site/js/mainnet-config.js"), token = require("../src/token.json");
const H = (n) => "0x" + String(n).padStart(64, "0"), OTHER = "0x1111111111111111111111111111111111111111", { ETH, USDC } = live.chains[8453].tokens;
const trade = (n, more) => ({ chainId: 8453, transactionHash: H(n), tradeId: n, timestamp: 1798300000 + n, sellToken: ETH.address, sellAmount: "0.002", buyToken: USDC.address, buyAmount: "7.5", volumeUsd: "7.55", fees: { integratorFee: { recipient: live.fee.recipient.toLowerCase() }, integratorFees: [] }, ...more });
const word = (n) => "0x" + BigInt(n).toString(16).padStart(64, "0");

// pages: 0x's answers in order. chain(method, params): the network's answer.
async function ask(t, { pages, chain = () => null, own } = {}) {
  const was = [globalThis.fetch, process.env.ZEROX_API_KEY], calls = []; process.env.ZEROX_API_KEY = "test-key"; t.mock.method(console, "error", () => {});
  if (own) live.chains[8453].vault.own = true;
  globalThis.fetch = async (url, o) => {
    if (String(url).startsWith("https://api.0x.org/")) { calls.push(new URL(url)); const x = pages?.[calls.length - 1]; return x ? Response.json(x) : new Response("{}", { status: 500 }); }
    return Response.json(JSON.parse(o.body).map((c) => ({ id: c.id, result: chain(c.method, c.params) })));
  };
  try {
    const r = await (await import("../netlify/functions/stats.mjs")).default(new Request("https://x.example/api/stats")), body = await r.text();
    assert.ok(!body.includes("test-key")); return { x: JSON.parse(body), calls, cache: r.headers.get("netlify-cdn-cache-control") };
  } finally { [globalThis.fetch] = was; if (was[1] == null) delete process.env.ZEROX_API_KEY; else process.env.ZEROX_API_KEY = was[1]; delete live.chains[8453].vault.own; }
}

test("nothing has happened yet: zeros, and no invented number", async (t) => {
  const { x, cache } = await ask(t, { pages: [{ trades: [] }] });
  assert.deepEqual(x.swaps, { count: 0, more: false, volumeUsd: 0, list: [] }); assert.deepEqual(x.tvl, []); assert.match(cache, /max-age=120/);
  if (!token.address) assert.deepEqual(x.burn, { launched: false, amount: 0 });
});
test("only swaps that paid Cropwell's fee count, newest first, with the status from the network", async (t) => {
  const { x, calls } = await ask(t, { pages: [{ trades: [trade(1), trade(2, { fees: { integratorFee: { recipient: OTHER } } })], nextCursor: "next" }, { trades: [trade(3), trade(3), trade(4)] }],
    chain: (m, [hash]) => m !== "eth_getTransactionReceipt" || hash === H(4) ? null : { status: hash === H(3) ? "0x0" : "0x1" } });
  assert.equal(calls[1].searchParams.get("cursor"), "next"); assert.equal(x.swaps.count, 3); assert.equal(x.swaps.volumeUsd, 22.65);
  assert.deepEqual(x.swaps.list.map((s) => [s.hash, s.status]), [[H(4), "unknown"], [H(3), "failed"], [H(1), "confirmed"]]);
  assert.deepEqual(x.swaps.list[0].sell, { symbol: "ETH", address: ETH.address, amount: "0.002" }); assert.equal(x.swaps.list[0].taker, undefined);
});
test("an unlisted token is shown by address, and cannot inflate the volume with an unlisted partner", async (t) => {
  const { x } = await ask(t, { pages: [{ trades: [trade(1, { buyToken: OTHER, tokens: [{ address: OTHER, symbol: "USDC" }] }), trade(2, { sellToken: OTHER, buyToken: OTHER, volumeUsd: "999999999" })] }] });
  assert.equal(x.swaps.list[1].buy.symbol, null); assert.equal(x.swaps.list[1].buy.address, OTHER); assert.equal(x.swaps.volumeUsd, 7.55);
});
test("when a source fails its part is empty, the rest stays, and the answer is kept only briefly", async (t) => {
  const { x, cache } = await ask(t, {}); assert.equal(x.swaps, null); assert.deepEqual(x.tvl, []); assert.match(cache, /max-age=20$/);
  assert.equal((await ask(t, { pages: [{ trades: [] }], own: true, chain: () => "0x" })).x.tvl, null);
});
test("TVL is what Cropwell's own vault holds", async (t) => {
  const { x } = await ask(t, { pages: [{ trades: [] }], own: true, chain: (m, [c]) => { assert.equal(c.to, live.chains[8453].vault.address); return word(1234500000); } });
  assert.deepEqual(x.tvl, [{ chain: 8453, asset: "USDC", address: live.chains[8453].vault.address, amount: 1234.5 }]);
});
