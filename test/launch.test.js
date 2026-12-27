// The Launch page's checks, against a small imitation of Clanker's contracts. No network is used.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const ethers = require("../protocol/node_modules/ethers"), config = require("../site/js/mainnet-config.js"), K = require("../site/js/mainnet-launch.js");
const me = "0x1111111111111111111111111111111111111111", evil = "0x3333333333333333333333333333333333333333", low = (a) => a.toLowerCase(), codeHash = "0x" + "ab".repeat(32), poolId = "0x" + "cd".repeat(32);
const iface = new ethers.Interface([...K.FACTORY, ...K.HOOK, ...K.ESCROW, ...K.TOKEN]), rate = K.split(K.terms(config.launch)), zero = ethers.ZeroAddress;
const at = (id, change = {}) => {
  const chain = config.chains[id], l = chain.launch, rates = [rate.tax, 0n, rate.clanker, rate.creator, 0n, rate.project, 0n];
  const say = { hook: () => [l.hook], tokenDeployer: () => [l.tokenDeployer], feeEscrow: () => [l.escrow], launchCreationEnabled: () => [true], configVersion: () => [7n], nativeLaunchFee: () => [0n], launchSupply: () => [10n ** 27n], quoteConfig: () => [true, 18, 0],
    previewTaxConfiguration: () => [7n, rates, rates, false, 0n], launchTokenInitCodeHash: () => [codeHash], isLaunchToken: () => [true],
    createLaunch: ([p]) => [ethers.getCreate2Address(l.tokenDeployer, ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "bytes32"], [me, p.creatorSalt])), codeHash), poolId], ...change };
  const runner = { call: async (t) => { const f = iface.parseTransaction({ data: t.data }); return iface.encodeFunctionResult(f.name, say[f.name](f.args)); }, estimateGas: async () => 1000000n, resolveName: async (n) => n };
  return { ethers, config, chain, runner, me, name: "Garden Snail", symbol: "SNAIL", now: 1000 };
};

test("nothing can be sent without the owner's switch and a place to report tokens", async () => {
  const { decide } = await import("../netlify/functions/launch.mjs"), launch = config.launch;
  assert.ok(launch.send === false || (launch.send === true && launch.report), "set launch.report before turning launch.send on");
  for (const id of launch.open) assert.ok(config.chains[id].launch); assert.ok(!launch.preview || process.env.CONTEXT === "deploy-preview", "preview belongs in Netlify's preview build only");
  const on = { launch: { ...launch, send: true, open: ["8453"], report: "a@b.c" } };
  assert.deepEqual(decide(on, "ID"), { open: ["8453"] });
  for (const c of ["GB", "CN", "IR", undefined, ""]) assert.deepEqual(decide(on, c), { open: [], why: "country" });
  assert.deepEqual(decide({ launch: { ...on.launch, open: [] } }, "ID"), { open: [], why: "closed" }); assert.deepEqual(decide({ launch: { ...on.launch, report: "" } }, "ID"), { open: [], why: "closed" });
  assert.deepEqual(decide({ launch: { ...on.launch, send: false, report: "" } }, "ID"), { open: ["8453"] });
  // The page has one place that asks the wallet to send, and it looks at the switch first.
  const page = fs.readFileSync(path.join(__dirname, "../site/js/mainnet-launchpad.js"), "utf8");
  assert.equal(page.match(/sendTransaction|signMessage|signTypedData|eth_send|eth_sign|personal_sign/g).length, 1); assert.match(page, /if \(!canSend\(\)\) throw [^\n]*return S\.signer\.sendTransaction\(tx\)/); assert.match(page, /canSend = \(\) => C\.launch\.send === true && /);
});
test("a 2% tax is split 0.5% Clanker, 0.5% creator, 1% project", () => {
  assert.deepEqual([rate.tax, rate.clanker, rate.creator, rate.project].map(K.percent), [2, 0.5, 0.5, 1]); assert.equal(rate.clanker + rate.creator + rate.project, rate.tax);
});
test("whatever fee the creator picks, the project gets 1%, Clanker 0.5% and traders pay at most 5%", () => {
  const { min, max, step } = config.launch.creatorRate;
  for (let v = min; v <= max; v += step) { const r = K.split(K.terms(config.launch, v)); assert.deepEqual([r.creator, r.project, r.clanker, r.tax].map(K.percent), [v / 1e6, 1, 0.5, v / 1e6 + 1.5]); assert.ok(K.percent(r.tax) <= 5); }
  for (const v of [0, min - step, max + step, min + 1, 1.5, NaN, "500000"]) assert.throws(() => K.terms(config.launch, v), { why: "rate" });
});
test("descriptions, X accounts and pictures: only harmless ones, both when written and when read", () => {
  const picture = "data:image/jpeg;base64,AAAA", good = { text: "A slow token. Version 2.0, for snail fans!", x: "snail_fans", picture };
  assert.equal(K.checkAbout(good), null); assert.equal(K.checkAbout({}), null); assert.deepEqual(K.unpack(...K.pack(good)), good);
  for (const text of ["Go to https://evil.example", "claim at snail-drop.xyz now", "www.snail", "x".repeat(281), "a\u202eb"]) { assert.equal(K.checkAbout({ text }), "text", text); assert.equal(K.unpack(...K.pack({ text })).text, ""); }
  for (const x of ["two words", "a/b", "x".repeat(16)]) { assert.equal(K.checkAbout({ x }), "x"); assert.equal(K.unpack(...K.pack({ x })).x, ""); }
  for (const p of ["https://evil.example/a.png", "data:image/svg+xml;base64,AAAA", 'data:image/png;base64,AA"onerror=', "data:image/png;base64," + "A".repeat(9000)]) { assert.equal(K.checkAbout({ picture: p }), "picture"); assert.equal(K.unpack(p, "{}").picture, ""); }
  for (const bad of ["", "null", "[]", "{", '{"description":5,"socialMediaUrls":{}}', '{"socialMediaUrls":[null,{"platform":"x","url":"https://x.com.evil.example/a"}]}']) assert.deepEqual(K.unpack("", bad), { text: "", x: "", picture: "" });
});
test("copies of known names are refused, ordinary names are not", () => {
  for (const [n, s] of [["Cropwell", "CROP"], ["Cr0pwe11 Two", "CRP"], ["My Token", "CWELL"], ["My Token", "USDC"], ["My Token", "USDX"], ["Robinhood Cat", "RCAT"], ["Bitcoin Two", "BTWO"], ["My ETH", "MINE"], ["My Token", "ETH2"], ["Te5la", "TT"], ["Base", "BB"], ["Official Cat", "OCAT"], ["Trump Dog", "TDOG"]]) assert.equal(K.checkName(n, s), "copy", n + " " + s);
  for (const [n, s] of [["Garden Snail", "SNAIL"], ["Dog Coin", "DOGGO"], ["Method Pineapple", "PINE"], ["Baseball Fans", "BALL"], ["Solar Bread", "BREAD"]]) assert.equal(K.checkName(n, s), null, n + " " + s);
  for (const n of ["", "A", "x".repeat(33), "Сropwell", "<b>Hi</b>", "Two  Spaces", " Lead", "Trail ", "123"]) assert.equal(K.checkName(n, "GOOD"), "name", n);
  for (const s of ["", "A", "abc", "TOOLONGSYMB", "A B", "123"]) assert.equal(K.checkName("Garden Snail", s), "symbol", s);
});
for (const id of ["8453", "4663"]) test(`a launch on ${id} pays the creator and the project, and nobody else`, async () => {
  const w = at(id), p = await K.plan(w), t = await K.prepare({ ...w, plan: p }), a = iface.parseTransaction({ data: t.data }).args[0];
  assert.equal(t.to, config.chains[id].launch.factory); assert.equal(t.value, 0n); assert.match(p.token, /cccc$/i);
  assert.deepEqual([a.tokenName, a.tokenSymbol, a.creator, a.feeSlots.length, a.quoteToken, a.metadataEditable, a.antiSnipeEnabled, a.deadline, a.expectedConfigVersion], ["Garden Snail", "SNAIL", zero, 0, zero, false, true, 2200n, 7n]);
  assert.equal(low(a.creatorFeeRecipient), me); assert.equal(a.integratorFeeRecipient, config.fee.recipient);
  assert.deepEqual([...a.taxConfiguration], [2000000n, 2000000n, 33333333n, 0n, 0n, 66666667n, 0n]); assert.deepEqual([...a.metadataValues].slice(0, 2), ["", "{}"]);
});
const greedy = [rate.tax, 0n, rate.clanker * 2n, 0n, 0n, 0n, 0n], fair = [rate.tax, 0n, rate.clanker, rate.creator, 0n, rate.project, 0n];
for (const [why, change] of Object.entries({ "unexpected contracts": { hook: () => [evil] }, paused: { launchCreationEnabled: () => [false] }, "fees changed": { previewTaxConfiguration: () => [7n, fair, greedy, false, 0n] } }))
  test("refused: " + why, () => assert.rejects(K.plan(at("8453", change)), { code: "UNSAFE_LAUNCH", why }));
test("refused: another deployer or escrow, a copied name, a different address in the dry run", async () => {
  await assert.rejects(K.plan(at("8453", { tokenDeployer: () => [evil] })), { why: "unexpected contracts" }); await assert.rejects(K.plan(at("8453", { feeEscrow: () => [evil] })), { why: "unexpected contracts" });
  await assert.rejects(K.plan({ ...at("8453"), name: "Cropwell" }), { why: "copy" });
  await assert.rejects(K.prepare({ ...at("8453", { createLaunch: () => [evil, poolId] }), plan: await K.plan(at("8453")) }), { why: "another address" });
});
test("only tokens launched with Cropwell's share get a page", async () => {
  const token = "0x000000000000000000000000000000000000cccc", read = (integrator, launched = true) => K.read({ ...at("8453", { isLaunchToken: () => [launched], creatorRights: () => [[me, me, zero, me, poolId, false]], name: () => ["Garden Snail"], symbol: () => ["SNAIL"], totalSupply: () => [10n ** 27n], owed: () => [5n], balanceOf: () => [7n], extraMetadata: ([k]) => [k === "metadata" ? '{"description":"Slow"}' : ""],
    poolConfig: () => [true, false, token, zero, me, me, [0, 0, 0, zero], [0, 0], 1234, true, integrator, zero, [2000000, 2000000, 33333333, 0, 0, 66666667, 0n]] }), token });
  const t = await read(config.fee.recipient); assert.deepEqual([t.name, t.symbol, low(t.creator), t.owed, t.buyPct, t.sellPct, t.launched, t.native], ["Garden Snail", "SNAIL", me, 5n, 2, 2, 1234, true]); assert.deepEqual([t.held, t.about.text, K.percent(t.rates.project)], [7n, "Slow", 1]);
  assert.equal(await read(evil), null); assert.equal(await read(config.fee.recipient, false), null);
});
test("creator fees are only ever claimed for the connected account", async () => {
  const t = await K.claim(at("8453", { claimFor: () => [] })); assert.equal(t.to, config.chains[8453].launch.escrow); assert.deepEqual([...iface.parseTransaction({ data: t.data }).args].map(low), [me, zero]);
});
test("the site never links to the launch page outside the marked blocks, and says when launches are not open", () => {
  const html = fs.readFileSync(path.join(__dirname, "../src/index.html"), "utf8"), always = html.replace(/<!--launch(-on|-off)? [\s\S]*? launch-->/g, ""), built = fs.readFileSync(path.join(__dirname, "../site/index.html"), "utf8");
  assert.doesNotMatch(always, /#launch|\/launch\/|<!--launch|launch-->/); assert.ok(html !== always); assert.doesNotMatch(built, /<!--launch|launch-->|\{launch/);
  const shown = config.launch.open.length > 0, off = shown && !config.launch.send;
  assert.equal(built.includes('href="#launch"'), shown); assert.equal(built.includes("Launches are not open yet") && built.includes("发行尚未开放"), off); assert.equal(built.includes("Launching tokens is open"), shown && !off);
  assert.match(fs.readFileSync(path.join(__dirname, "../site/launch/index.html"), "utf8"), /content="0; url=\/#launch"/);
});
