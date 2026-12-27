// The Liquidity page's arithmetic and its checks before anything is signed, against a small imitation of Uniswap. No network is used.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const ethers = require("../protocol/node_modules/ethers"), config = require("../site/js/mainnet-config.js"), Lp = require("../site/js/mainnet-lp.js");
const me = "0x1111111111111111111111111111111111111111", evil = "0x3333333333333333333333333333333333333333", owner = config.fee.recipient, low = (a) => a.toLowerCase(), E18 = 10n ** 18n;
const iface = new ethers.Interface([...Lp.MANAGER, ...Lp.POOL, ...Lp.FACTORY, ...Lp.TOKEN.slice(1)]), TICK = -202698, now = 1_800_000_000_000, deadline = 1_800_001_200n;

function world(id, change = {}, n = 0) {
  const chain = config.chains[id], pool = chain.lp.pools[n], { tokens } = Lp.sides(chain, pool), fees = [2n * E18 / 1000n, 5n * 10n ** 6n];
  const say = { factory: () => [chain.lp.factory], WETH9: () => [chain.tokens.WETH.address], getPool: () => [pool.address], slot0: () => [Lp.sqrtAt(TICK), TICK, 0, 100, 100, 102, true], tickSpacing: () => [60], observe: () => [[0n, BigInt(TICK) * 600n], [0n, 0n]],
    decimals: () => [Lp.meta(chain, pool.token).dec], allowance: () => [0n], balanceOf: () => [1n], tokenOfOwnerByIndex: () => [7n], ownerOf: () => [me], positions: () => [0n, ethers.ZeroAddress, ...tokens, pool.fee, -887220, 887220, 10n ** 15n, 0n, 0n, 0n, 0n], collect: () => fees, multicall: () => [[]], ...change };
  const call = async (t) => { const f = iface.parseTransaction({ data: t.data }); return iface.encodeFunctionResult(f.name, say[f.name](f.args)); };
  return { chain, pool, tokens, fees, at: { ethers, chain, me, runner: { call, estimateGas: async () => 100000n, resolveName: async (x) => x } } };
}
const steps = (tx) => iface.parseTransaction({ data: tx.data }).args[0].map((d) => { const f = iface.parseTransaction({ data: d }); return [f.name, f.args.toArray(true)]; });

test("listed pools and Uniswap's contracts", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(config.chains).map(([id, c]) => [id, [c.lp.manager, c.lp.factory]])), { 4663: ["0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3", "0x1f7d7550B1b028f7571E69A784071F0205FD2EfA"], 8453: ["0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1", "0x33128a8fC17869897dcE68Ed026d694621f6FDfD"] });
  for (const c of Object.values(config.chains)) for (const a of [c.lp.manager, c.lp.factory, ...c.lp.pools.map((p) => p.address)]) assert.equal(ethers.getAddress(low(a)), a);
});
test("the project's share is 1% of collected fees", () => assert.equal(config.lpFeeBps, 100));
test("prices at the ends match Uniswap's published limits", () => {
  assert.equal(Lp.sqrtAt(-887272), 4295128739n); assert.equal(Lp.sqrtAt(887272), 1461446703485210103287273052203988822378723970342n); assert.equal(Lp.sqrtAt(0), 1n << 96n);
});
test("impermanent loss matches the known formula and grows as the range narrows", () => {
  const p = Lp.sqrtAt(TICK), loss = (f, m) => { const [l, u] = Lp.range(TICK, 60, f); return Lp.shortfall(p, Lp.sqrtAt(l), Lp.sqrtAt(u), m); };
  for (const m of [0.5, 2]) { assert.ok(Math.abs(loss(0, m) - 100 * (1 - 2 * Math.sqrt(m) / (1 + m))) < 0.001); assert.ok(loss(2, m) > loss(0, m) && loss(1.25, m) > loss(2, m)); }
  assert.ok(loss(0, 1) < 1e-9);
});
for (const id of ["8453", "4663"]) for (const factor of [0, 2, 1.25]) for (const side of ["eth", "token"]) test(`deposit on ${id}, range ${factor}, amount given in ${side}`, async () => {
  const w = world(id), amount = side === "eth" ? E18 : 3000n * 10n ** 6n, plan = await Lp.planAdd({ ...w.at, pool: w.pool, factor, side, amount, slippageBps: 100 });
  const eth = plan.state.ethIs, i = side === "eth" ? eth : 1 - eth; assert.equal(plan.pay[i], amount); assert.equal(plan.approve, true);
  for (const k of [0, 1]) assert.ok(plan.min[k] > 0n && plan.min[k] < plan.pay[k], "minimum");
  // A move of just under 1% is allowed and one of 2% is not.
  const used = (tick) => { const p = Lp.sqrtAt(tick), q = 1n << 96n, l = [plan.pay[0] * p * plan.b / q / (plan.b - p), plan.pay[1] * q / (p - plan.a)], x = Lp.amounts(p, plan.a, plan.b, l[0] < l[1] ? l[0] : l[1], true); return x.every((y, k) => y >= plan.min[k]); };
  assert.ok(used(TICK) && used(TICK + 95) && used(TICK - 95)); assert.ok(!used(TICK + 200) && !used(TICK - 200));
  const tx = await Lp.prepare({ ...w.at, plan, recipient: owner, now }), [mint, refund] = steps(tx); assert.equal(tx.to, w.chain.lp.manager); assert.equal(tx.value, plan.pay[eth]);
  assert.deepEqual(mint, ["mint", [[...w.tokens, BigInt(w.pool.fee), BigInt(plan.lower), BigInt(plan.upper), ...plan.pay, ...plan.min, me, deadline]]]); assert.deepEqual(refund, ["refundETH", []]);
});
test("the project's share comes from the fees only, and the rest goes to the user", async () => {
  const w = world(8453), run = async (part, feeBps) => { const plan = await Lp.planRemove({ ...w.at, id: 7n, part, slippageBps: 100, feeBps }); return { plan, calls: steps(await Lp.prepare({ ...w.at, plan, recipient: owner, now })) }; };
  const all = (1n << 128n) - 1n, cut = w.fees.map((f) => f / 10n), c = await run(0, 1000);
  assert.deepEqual(c.calls, [["collect", [[7n, owner, ...cut]]], ["collect", [[7n, ethers.ZeroAddress, all, all]]], ["unwrapWETH9", [w.fees[0] - cut[0], me]], ["sweepToken", [w.tokens[1], w.fees[1] - cut[1], me]]]);
  const r = await run(100, 1000); assert.deepEqual(r.plan.cut, cut); assert.deepEqual(r.calls.map((x) => x[0]), ["collect", "decreaseLiquidity", "collect", "unwrapWETH9", "sweepToken", "burn"]);
  assert.equal(r.calls[1][1][0][1], 10n ** 15n); assert.ok(r.plan.min.every((x, i) => x > 0n && x < r.plan.out[i])); assert.ok(r.calls[1][1][0].slice(2, 4).every((x, i) => x === r.plan.min[i]));
  const h = await run(50, 0); assert.deepEqual(h.calls.map((x) => x[0]), ["decreaseLiquidity", "collect", "unwrapWETH9", "sweepToken"]); assert.ok(!JSON.stringify(h.calls, (k, v) => typeof v === "bigint" ? String(v) : v).includes(owner));
});
test("lists the user's positions, their value and waiting fees", async () => {
  const w = world(4663), { list, more } = await Lp.positions(w.at); assert.equal(more, false); assert.equal(list.length, 1); assert.deepEqual(list[0].fees, w.fees); assert.ok(list[0].active);
  assert.equal((await Lp.positions(world(4663, { positions: () => [0n, ethers.ZeroAddress, evil, me, 500, -60, 60, 1n, 0n, 0n, 0n, 0n] }).at)).list.length, 0);
});
const add = (w) => Lp.planAdd({ ...w.at, pool: w.pool, factor: 0, side: "eth", amount: E18, slippageBps: 100 });
for (const [name, change, why] of [["another factory", { factory: () => [evil] }, "not Uniswap's pool"], ["another pool", { getPool: () => [evil] }, "not Uniswap's pool"], ["another wrapped ETH", { WETH9: () => [evil] }, "not Uniswap's pool"], ["another number of decimals", { decimals: () => [9] }, "another token"], ["a jumping price", { observe: () => [[0n, BigInt(TICK - 300) * 600n], [0n, 0n]] }, "price is jumping"]])
  test("deposit refused: " + name, () => assert.rejects(add(world(8453, change)), { code: "UNSAFE_LP", why }));
const n = config.chains[8453].lp.pools.findIndex((p) => p.token === "BRETT"), avg = (d) => ({ observe: () => [[0n, BigInt(TICK - d) * 600n], [0n, 0n]] });
test("meme tokens: wider limits, and leaving stays possible when a deposit is refused", async () => {
  const leave = (w) => Lp.planRemove({ ...w.at, id: 7n, part: 100, slippageBps: 300, feeBps: 100 });
  await add(world(8453, avg(400), n)); await assert.rejects(add(world(8453, avg(600), n)), { why: "price is jumping" });
  await leave(world(8453, avg(900), n)); await assert.rejects(leave(world(8453, avg(1100), n)), { why: "price is jumping" });
  const gone = { observe: () => { throw Object.assign(new Error("OLD"), { code: "CALL_EXCEPTION" }); } }; await assert.rejects(add(world(8453, gone, n)), { why: "no price history" }); await leave(world(8453, gone, n));
});
test("finds a pasted token's pools with at least 1 ETH, largest first", async () => {
  const pools = { 500: "0x" + "5".repeat(40), 3000: "0x" + "6".repeat(40), 10000: "0x" + "7".repeat(40) }, eth = { 5: E18 / 2n, 6: 2n * E18, 7: 9n * E18 };
  const w = world(8453, { getPool: (a) => [pools[a[2]] || ethers.ZeroAddress], balanceOf: (a) => [eth[a[0][2]]] }); assert.deepEqual(await Lp.find({ ...w.at, address: evil }), [{ fee: 10000, address: pools[10000] }, { fee: 3000, address: pools[3000] }]);
});
test("counts ETH positions in tokens that are not listed, and survives a token that blocks transfers", async () => {
  const weth = config.chains[8453].tokens.WETH.address, x = await Lp.positions(world(8453, { positions: () => [0n, ethers.ZeroAddress, evil, weth, 500, -60, 60, 1n, 0n, 0n, 0n, 0n] }).at); assert.deepEqual([x.list.length, x.other, x.failed], [0, 1, 0]);
  const y = await Lp.positions(world(8453, { collect: () => { throw new Error("blocked"); } }, n).at); assert.deepEqual([y.list.length, y.other, y.failed], [0, 0, 1]);
});
test("tokens only the Liquidity page lists stay off the swap list and are in alphabetical order", () => {
  for (const c of Object.values(config.chains)) { const k = Object.keys(c.lp.tokens); assert.deepEqual(k, [...k].sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1)); for (const t of k) { assert.ok(!c.tokens[t]); assert.ok(c.lp.pools.some((p) => p.token === t)); assert.equal(ethers.getAddress(low(c.lp.tokens[t].address)), c.lp.tokens[t].address); } }
});
test("someone else's position is refused", () => assert.rejects(Lp.planRemove({ ...world(8453, { ownerOf: () => [evil] }).at, id: 7n, part: 100, slippageBps: 100, feeBps: 0 }), { why: "not your position" }));
test("approves Uniswap for the exact amount only", async () => {
  const w = world(8453), plan = await add(w); let sent; w.at.runner.sendTransaction = async (t) => { sent = t; return { hash: "0x" }; };
  await Lp.approve({ ...w.at, plan }); const f = iface.parseTransaction({ data: sent.data }); assert.equal(low(sent.to), low(w.chain.tokens.USDC.address)); assert.deepEqual([f.name, ...f.args], ["approve", w.chain.lp.manager, plan.pay[1]]);
});
test("no practice contract, and the wallet link opens this page", () => {
  const code = ["mainnet-lp.js", "mainnet-pool.js"].map((f) => fs.readFileSync(path.join(__dirname, "../site/js", f), "utf8")).join("\n"); assert.doesNotMatch(code, /ARTIFACTS|deployments|MaxUint256/);
  assert.match(fs.readFileSync(path.join(__dirname, "../site/pool/index.html"), "utf8"), /content="0; url=\/#pool"/);
});

test("past fees as a yearly rate, for depositors only", () => {
  // $1,000,000 traded at 0.3% is $3,000. Uniswap keeps a sixth, Cropwell 1% of the rest: $2,475 a day on $10,000,000.
  const x = { volume: 1e6, money: 1e7, fee: 3000, feeBps: 100 }, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  near(Lp.feeApr(x), 2475 / 1e7 * 365); near(Lp.feeApr({ ...x, fee: 500 }), 500 * 0.75 * 0.99 / 1e7 * 365); assert.equal(Lp.feeApr({ ...x, volume: 0 }), 0);
  for (const gone of [{ volume: null }, { money: null }, { money: 0 }]) assert.equal(Lp.feeApr({ ...x, ...gone }), null);
});
test("the function returns two numbers per listed pool and nothing else", async (t) => {
  const { default: handler } = await import("../netlify/functions/pools.mjs"), real = globalThis.fetch, asked = []; t.after(() => { globalThis.fetch = real; }); t.mock.method(console, "error", () => {});
  const ours = config.chains[8453].lp.pools[0].address, pair = (o) => ({ chainId: "base", pairAddress: ours, volume: { h24: 5 }, liquidity: { usd: 7 }, info: { x: "ad" }, ...o }); let answer = { pairs: [pair(), pair({ pairAddress: evil }), pair({ chainId: "ethereum", volume: { h24: 9 } })] };
  globalThis.fetch = async (u) => { asked.push(u); return answer ? Response.json(answer) : new Response("", { status: 500 }); };
  const ask = async (q, init) => { const r = await handler(new Request("https://x.test/api/pools" + q, init)); return [r.status, await r.json()]; };
  const [status, body] = await ask("?chain=8453"); assert.equal(status, 200); assert.deepEqual(body.pools, { [low(ours)]: { volume: 5, money: 7 } }); assert.ok(asked[0].startsWith("https://api.dexscreener.com/latest/dex/pairs/base/0x"));
  answer = { pairs: [pair({ volume: { h24: "5" }, liquidity: null })] }; assert.deepEqual((await ask("?chain=8453"))[1].pools, { [low(ours)]: { volume: null, money: null } });
  answer = { pairs: null }; assert.equal((await ask("?chain=8453"))[0], 502); answer = null; assert.equal((await ask("?chain=4663"))[0], 502);
  const n = asked.length; for (const q of ["", "?chain=1", "?chain=__proto__"]) assert.equal((await ask(q))[0], 400); assert.equal((await ask("?chain=8453", { method: "POST" }))[0], 405); assert.equal(asked.length, n);
});
