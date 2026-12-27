// Runs against a local node with a testnet chain id: PORT and CHAIN from the environment.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const ethers = require("../protocol/node_modules/ethers"), D = require("../protocol/scripts/deployer.js"), { deployEverything: deployAll } = require("../protocol/scripts/lib-markets.js"), brand = require("../protocol/brand.js"), artifacts = require("../protocol/scripts/artifacts.js")();
const src = path.join(__dirname, "../protocol");

for (const [chainId, port] of [[46630, 8611], [84532, 8612]]) test(`deploys on ${chainId}, resumes after an interruption, sweeps the rest`, async (t) => {
  const cfg = path.join(src, `sim-${chainId}.config.js`);
  fs.writeFileSync(cfg, `const c=require("./hardhat.config.js");c.networks.hardhat.chainId=${chainId};module.exports=c;`);
  const node = spawn("node", ["node_modules/hardhat/internal/cli/cli.js", "--config", cfg, "node", "--port", port], { cwd: src, stdio: "ignore" });
  t.after(() => { node.kill(); fs.rmSync(cfg, { force: true }); });
  const provider = new ethers.JsonRpcProvider(`http://127.0.0.1:${port}`, chainId, { staticNetwork: true, cacheTimeout: -1 }); provider.pollingInterval = 30;
  for (let i = 0; i < 100; i++) { if (await fetch(`http://127.0.0.1:${port}`).then(() => 1, () => 0)) break; await new Promise((r) => setTimeout(r, 200)); }
  const w = ethers.Wallet.createRandom(), owner = ethers.Wallet.createRandom().address;
  await (await (await provider.getSigner(0)).sendTransaction({ to: w.address, value: ethers.parseEther("1") })).wait();
  const plan = await D.budget(provider, w.address); assert.ok(plan.balance >= plan.min);
  let stored; const job = { recipient: owner, liquidity: String(10n ** 16n), threshold: String(6418n * 10n ** 18n) }, base = { ethers, provider, key: w.privateKey, chainId, deployAll, artifacts, brand, lag: 5 };
  await assert.rejects(D.run({ ...base, job, save: () => { stored = JSON.stringify(job); }, onStep: (s) => { if (s.n === 13) throw new Error("tab closed"); } }));
  const again = JSON.parse(stored); assert.equal(again.txs.length, 12);
  const d = await D.run({ ...base, job: again, save: () => {}, onStep: () => {} });
  assert.equal(await provider.getTransactionCount(w.address), 28, "no step was sent twice");
  const token = new ethers.Contract(d.token, artifacts.ProjectToken.abi, provider);
  assert.equal(await token.balanceOf(d.takeProfit), 5n * 10n ** 25n);
  let gas = 0n; for (const x of again.txs) gas += (await provider.getTransactionReceipt(x.hash)).gasUsed;
  console.log(chainId, "gas for all steps", gas); assert.ok(gas < D.GAS);
  for (const x of again.txs) assert.ok((await provider.getTransactionReceipt(x.hash)).gasUsed < 15_000_000n, "fits a per-transaction gas cap");
  await D.sweep({ ethers, provider, key: w.privateKey, to: owner }); assert.ok(await provider.getBalance(owner) > 0n);
});
test("mainnet ids are refused", () => assert.rejects(D.run({ chainId: 8453 })));
test("the public site has no deployment page, and makes no key except the futures page's trading key", () => {
  const dir = path.join(__dirname, "../site/js"), read = (f) => fs.readFileSync(path.join(dir, f), "utf8"), rest = fs.readdirSync(dir).filter((f) => f !== "mainnet-futures.js").map(read).join("\n");
  assert.ok(!fs.existsSync(path.join(dir, "deployer.js")));
  assert.doesNotMatch(rest + fs.readFileSync(path.join(__dirname, "../src/index.html"), "utf8"), /createRandom|privateKey|new ethers\.Wallet|#deploy/);
  // Allowed by the owner on 27 December 2026: one key, kept in this browser, read in one place only to sign, never logged or sent.
  const page = read("mainnet-futures.js"), count = (r) => (page.match(r) || []).length;
  assert.deepEqual([/createRandom/g, /privateKey/g, /new ethers\.Wallet/g, /\.secret\b/g, /#deploy|console\./g].map(count), [1, 1, 1, 1, 0]);
  assert.match(page, /new ethers\.Wallet\(k\.secret\)\.signTypedData\(/);
});
