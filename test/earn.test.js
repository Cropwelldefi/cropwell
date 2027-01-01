// The Earn page's checks before a deposit or withdrawal, against a small imitation of a vault. No network is used.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const ethers = require("../protocol/node_modules/ethers"), config = require("../site/js/mainnet-config.js"), V = require("../site/js/mainnet-vault.js"), Rates = require("../site/js/mainnet-rates.js");
const me = "0x1111111111111111111111111111111111111111", evil = "0x3333333333333333333333333333333333333333", low = (a) => a.toLowerCase(), U = 10n ** 6n, E12 = 10n ** 12n;
const iface = new ethers.Interface([...V.VAULT, ...V.TOKEN.slice(1), ...V.FACTORY]);

// One share is worth 1.05 of the token, unless a test changes the answers.
function world(id, change = {}) {
  const chain = config.chains[id], token = chain.tokens[chain.vault.asset], calls = [];
  const say = { isVaultV2: () => true, asset: () => token.address, decimals: () => 18n, performanceFee: () => 10n ** 17n, managementFee: () => 0n, allowance: () => 0n,
    balanceOf: (_, to) => low(to) === low(chain.vault.address) ? 100n * U * E12 : 50n * U, previewDeposit: ([a]) => a * E12 * 100n / 105n, previewRedeem: ([s]) => s * 105n / 100n / E12, previewWithdraw: ([a]) => (a * E12 * 100n + 104n) / 105n,
    deposit: ([a]) => a * E12 * 100n / 105n, withdraw: ([a]) => (a * E12 * 100n + 104n) / 105n, redeem: ([s]) => s * 105n / 100n / E12, ...change };
  const call = async (t) => { const f = iface.parseTransaction({ data: t.data }); calls.push([f.name, low(t.to), [...f.args]]); return iface.encodeFunctionResult(f.name, [say[f.name](f.args, t.to)]); };
  return { calls, at: { ethers, chain, me, runner: { call, estimateGas: async () => 100000n, resolveName: async (n) => n } } };
}

test("one checked vault per network, holding a listed token", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(config.chains).map(([id, c]) => [id, [c.vault.address, c.vault.asset]])), { 4663: ["0xBeEff033F34C046626B8D0A041844C5d1A5409dd", "USDG"], 8453: ["0xbeef0e0834849aCC03f0089F01f4F1Eeb06873C9", "USDC"] });
  for (const c of Object.values(config.chains)) for (const a of [c.vault.address, c.vault.factory]) assert.equal(ethers.getAddress(low(a)), a);
});
test("every option is named once, holds a listed token and says what backs it", () => {
  assert.equal(new Set(config.vaults.map((v) => low(v.address))).size, config.vaults.length); assert.equal(new Set(config.vaults.map((v) => v.id)).size, config.vaults.length);
  for (const v of config.vaults) { assert.equal(ethers.getAddress(low(v.address)), v.address); assert.ok(config.chains[v.chain].tokens[v.asset] && v.asset !== "ETH" && v.by && v.factory); assert.match(v.id, /^[a-z-]+$/); assert.ok(v.kinds.length && v.kinds.every((k) => Rates.KINDS.includes(k))); assert.equal(config.withVault(v).vault, v); }
});
test("APR and APY turn into each other correctly", () => {
  assert.ok(Math.abs(Rates.aprOf(0.0512711) - 0.05) < 1e-6); assert.ok(Math.abs(Rates.apyOfDaily(0.05) - 0.0512675) < 1e-6); assert.equal(Rates.aprOf(0), 0);
});
test("staking: listed tokens, each with its firm's own rate, and the cost of going in and out", () => {
  assert.deepEqual(config.stakes.map((s) => [s.chain, s.asset]), [["8453", "wstETH"], ["8453", "cbETH"], ["8453", "rETH"]]); assert.deepEqual(Object.keys(Rates.STAKING), config.stakes.map((s) => s.id));
  for (const s of config.stakes) { const t = config.chains[s.chain].tokens[s.asset]; assert.equal(ethers.getAddress(low(t.address)), t.address); assert.equal(t.dec, 18); assert.ok(config.pairOk("ETH", s.asset)); assert.ok(!config.vaults.some((v) => v.id === s.id)); }
  const [lido, coinbase, rocket] = Object.values(Rates.STAKING).map((x) => x.read), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} is not ${b}`);
  near(lido({ data: { smaApr: 2.29 } }), 0.023163); near(coinbase({ apy: "0.0246" }), 0.0246); near(rocket({ yearlyAPR: "2.09" }), 0.021119);
  for (const read of [lido, coinbase, rocket]) for (const bad of [null, {}, { apy: "" }, { apy: "9" }, { yearlyAPR: "x" }, { data: {} }]) assert.equal(read(bad), null);
  near(Rates.roundTrip(25), 0.008); assert.ok(Math.abs(Rates.monthsBack(0.008, Rates.apyOfDaily(0.024)) - 4) < 0.01); assert.equal(Rates.monthsBack(0.008, null), null);
  const csp = fs.readFileSync(path.join(__dirname, "../site/_headers"), "utf8"); for (const s of Object.values(Rates.STAKING)) assert.ok(csp.includes(" " + new URL(s.url).origin), s.url);
  assert.deepEqual([...config.vaults, ...config.stakes].filter((o) => Rates.matches(o, { token: "ETH", net: "all", kind: "staking" })), config.stakes);
});
test("filters and order", () => {
  const all = { token: "all", net: "all", kind: "all" }, pick = (f) => config.vaults.filter((v) => Rates.matches(v, { ...all, ...f })), ids = (l) => l.map((v) => v.id);
  assert.equal(pick({}).length, config.vaults.length); assert.ok(pick({ token: "ETH" }).every((v) => v.asset === "WETH") && pick({ token: "ETH" }).length); assert.ok(pick({ net: "4663" }).every((v) => v.chain === "4663")); assert.ok(pick({ kind: "rwa" }).every((v) => v.kinds.includes("rwa"))); assert.equal(pick({ net: "4663", token: "EURC" }).length, 0);
  // The highest rate never comes first by itself, and unknown rates go last.
  const stats = { "clearstar-base-rwa": { week: 0.09 }, "steakhouse-usdg": { week: 0.03 } }; assert.ok(Rates.order(config.vaults, "safe", stats)[0].kinds.includes("major")); assert.deepEqual(ids(Rates.order(config.vaults, "rate", stats)).slice(0, 2), ["clearstar-base-rwa", "steakhouse-usdg"]); assert.ok(Rates.order(config.vaults, "safe", stats).at(-1).small);
});
test("a WETH vault can take ETH: only the missing part is turned into WETH, at the network's own contract", async () => {
  const w = world(8453, { asset: () => config.chains[8453].tokens.WETH.address }), v = config.vaults.find((x) => x.asset === "WETH"); w.at.chain = config.withVault(v); w.at.runner.provider = { getBalance: async () => 7n };
  assert.equal((await V.read(w.at)).eth, 7n); const sent = []; w.at.runner.sendTransaction = async (t) => { sent.push(t); return { hash: "0x", wait: async () => {} }; };
  assert.equal((await V.planDeposit({ ...w.at, amount: 80n * U })).wrap, 30n * U); assert.equal((await V.planDeposit({ ...w.at, amount: 20n * U })).wrap, 0n);
  await V.wrap({ ...w.at, amount: 30n * U }); await V.unwrap({ ...w.at, amount: 5n });
  assert.deepEqual(sent.map((t) => [low(t.to), t.data.slice(0, 10), t.value ?? 0n]), [[low(config.chains[8453].tokens.WETH.address), "0xd0e30db0", 30n * U], [low(config.chains[8453].tokens.WETH.address), "0x2e1a7d4d", 0n]]);
});
test("reads the position and the vault's own fees", async () => {
  assert.deepEqual(await V.read(world(8453).at), { shares: 100n * U * E12, wallet: 50n * U, eth: 0n, worth: 105n * U, perfPct: 10, yearlyPct: 0 });
});
for (const [name, change] of Object.entries({ "unknown vault": { isVaultV2: () => false }, "another token": { asset: () => evil }, "other decimals": { decimals: () => 6n } }))
  test("refused: " + name, () => assert.rejects(V.read(world(8453, change).at), { code: "UNSAFE_VAULT" }));

for (const id of ["8453", "4663"]) test(`deposits and withdrawals on ${id} only ever pay the user`, async () => {
  const w = world(id), send = async (plan) => { const t = await V.prepare({ ...w.at, plan }), f = iface.parseTransaction({ data: t.data }); assert.equal(t.to, config.chains[id].vault.address); assert.equal(t.value, 0n); return [f.name, ...f.args]; };
  const put = await V.planDeposit({ ...w.at, amount: 21n * U }); assert.equal(put.approve, true);
  assert.deepEqual(await send(put), ["deposit", 21n * U, me]);
  assert.deepEqual(await send(await V.planWithdraw({ ...w.at, amount: 10n * U })), ["withdraw", 10n * U, me, me]);
  assert.deepEqual(await send(await V.planWithdraw({ ...w.at, amount: 105n * U })), ["redeem", 100n * U * E12, me, me]);
  await assert.rejects(V.planWithdraw({ ...w.at, amount: 105n * U + 1n }), { why: "more than the deposit" });
});
test("approves the vault for the exact amount only", async () => {
  const w = world(8453); let sent; w.at.runner.sendTransaction = async (t) => { sent = t; return { hash: "0x" }; };
  await V.approve({ ...w.at, amount: 7n * U }); const f = iface.parseTransaction({ data: sent.data });
  assert.equal(low(sent.to), low(config.chains[8453].tokens.USDC.address)); assert.deepEqual([f.name, ...f.args], ["approve", config.chains[8453].vault.address, 7n * U]);
  assert.equal((await V.planDeposit({ ...world(8453, { allowance: () => 7n * U }).at, amount: 7n * U })).approve, false);
});
test("bad prices are refused", async () => {
  await assert.rejects(V.planDeposit({ ...world(8453, { previewRedeem: ([s]) => s / E12 / 2n }).at, amount: U }), { code: "UNSAFE_VAULT" });
  await assert.rejects(V.planDeposit({ ...world(8453, { previewDeposit: () => 0n }).at, amount: U }), { code: "UNSAFE_VAULT" });
  const worse = (kind, change) => { const w = world(8453, change); return V.prepare({ ...w.at, plan: kind }); };
  await assert.rejects(worse({ kind: "deposit", amount: U, shares: U * E12 }, { deposit: () => U * E12 * 99n / 100n }), { why: "the price moved" });
  await assert.rejects(worse({ kind: "redeem", amount: U, shares: U * E12 }, { redeem: () => U * 99n / 100n }), { why: "the price moved" });
  await assert.rejects(worse({ kind: "withdraw", amount: U, shares: U * E12 }, { withdraw: () => U * E12 * 101n / 100n }), { why: "the price moved" });
});
test("Earn takes no Cropwell fee and uses no practice contract", () => {
  const code = ["mainnet-earn.js", "mainnet-rates.js", "mainnet-vault.js"].map((f) => fs.readFileSync(path.join(__dirname, "../site/js", f), "utf8")).join("\n");
  assert.doesNotMatch(code, /recipient|ARTIFACTS|deployments|MaxUint256/);
  assert.match(fs.readFileSync(path.join(__dirname, "../site/earn/index.html"), "utf8"), /content="0; url=\/#earn"/);
});

// Figures read on Base on 31 December 2026, when Clearstar Base RWA refused every deposit.
test("a vault above its manager's limit is seen as full, others keep their room", async () => {
  const abi = ethers.AbiCoder.defaultAbiCoder(), MAX = 2n ** 128n - 1n, WAD = 10n ** 18n, adapter = "0xDd82ac78B8db81F4DBCf79226f3409cC997298c1", token = "0x74854B7089281d6e45D33E204854D5bb450687CA", M = "tuple(address,address,address,address,uint256)";
  const market = [config.chains[8453].tokens.USDC.address, token, evil, evil, 915n * 10n ** 15n], key = (t, v) => ethers.keccak256(abi.encode(t, v)), ids = [key(["string", "address"], ["this", adapter]), key(["string", "address"], ["collateralToken", token]), key(["string", "address", M], ["this/marketParams", adapter, market])];
  const outer = new ethers.Interface(["function aggregate3((address target, bool allowFailure, bytes callData)[]) view returns ((bool success, bytes returnData)[])"]), inner = new ethers.Interface(["totalAssets() view returns (uint256)", "liquidityAdapter() view returns (address)", "liquidityData() view returns (bytes)", "allocation(bytes32) view returns (uint256)", "absoluteCap(bytes32) view returns (uint256)", "relativeCap(bytes32) view returns (uint256)"].map((f) => "function " + f));
  const room = async (vault) => (await V.rooms({ ethers, vaults: [{ address: me }], runner: { resolveName: async (n) => n, call: async (t) => outer.encodeFunctionResult("aggregate3", [outer.parseTransaction({ data: t.data }).args[0].map(([, , data]) => { const f = inner.parseTransaction({ data }), x = vault[f.name]; return x === undefined ? [false, "0x"] : [true, inner.encodeFunctionResult(f.name, [Array.isArray(x) ? x[ids.indexOf(f.args[0])] : x])]; })]) } }))[0];
  const rwa = { totalAssets: 1466817722582n, liquidityAdapter: adapter, liquidityData: abi.encode([M], [market]), allocation: [1466446982444n, 473682608215n, 473682608215n], absoluteCap: [MAX, 10n ** 13n, 10n ** 13n], relativeCap: [WAD, WAD / 4n, WAD / 4n] };
  assert.equal(await room(rwa), 0n);
  assert.equal(await room({ ...rwa, allocation: [0n, 300000000000n, 200000000000n] }), 1466817722582n / 4n - 300000000000n);
  assert.equal(await room({ ...rwa, relativeCap: [WAD, WAD, WAD] }), 10n ** 13n - 473682608215n);
  assert.equal(await room({ ...rwa, liquidityAdapter: ethers.ZeroAddress }), null); assert.equal(await room({ ...rwa, liquidityData: "0x", absoluteCap: [MAX], allocation: [5n], relativeCap: [WAD] }), MAX - 5n); assert.equal(await room({ ...rwa, relativeCap: undefined }), null);
  const cap = (a, n) => ({ cap_type: "market_v1", cap_data: abi.encode(["string", "address", M], ["this/marketParams", adapter, [market[0], a, evil, evil, 1n]]), allocated_assets: n });
  assert.deepEqual(Rates.collateral({ ethers, answer: { data: { allocations: [{ caps: [cap(token, "7"), cap(evil, "0"), cap(token, "5"), cap(ethers.ZeroAddress, "9"), { cap_type: "adapter", allocated_assets: "7" }] }, { caps: [cap(me, "2")] }] } } }), [[token, 12], [me, 2]]);
});
test("reads the collateral from a real answer of Morpho's", () => {
  // One market of Clearstar Base RWA, as Morpho sent it on 31 December 2026.
  const cap_data = "0x00000000000000000000000000000000000000000000000000000000000000e0000000000000000000000000dd82ac78b8db81f4dbcf79226f3409cc997298c1000000000000000000000000833589fcd6edb6e08f4c7c32d4f71b54bda02913000000000000000000000000a343e5053e26371909fb8a2e9b7b391a49e7d2fd00000000000000000000000007cd434a0f3a5b37a93337544f80d966064b91df00000000000000000000000046415998764c29ab2a25cbea6254146d50d226870000000000000000000000000000000000000000000000000cb2bba6f17b80000000000000000000000000000000000000000000000000000000000000000011746869732f6d61726b6574506172616d73000000000000000000000000000000";
  assert.deepEqual(Rates.collateral({ ethers, answer: { data: { allocations: [{ caps: [{ cap_type: "market_v1", cap_data, allocated_assets: "668294605639" }] }] } } }).map(([a, n]) => [low(a), n]), [["0xa343e5053e26371909fb8a2e9b7b391a49e7d2fd", 668294605639]]);
});
