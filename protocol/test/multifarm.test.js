const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const loadArtifacts = require("../scripts/artifacts");

const E = (n) => ethers.parseEther(String(n));
const DAY = 86400;
const MAX = ethers.MaxUint256;

async function fixture() {
  const [owner, sponsor, alice, bob, mallory] = await ethers.getSigners();
  const w = loadArtifacts().WETH9;
  const weth = await new ethers.ContractFactory(w.abi, w.bytecode, owner).deploy();
  const T = await ethers.getContractFactory("TestERC20");
  const usdc = await T.deploy("tUSDC", 6, 0), usdt = await T.deploy("tUSDT", 6, 0), cwell = await T.deploy("tCWELL", 18, 0), taxed = await T.deploy("TAX", 18, 100);
  const farm = await (await ethers.getContractFactory("MultiFarm")).deploy(weth, owner, [weth, usdc, usdt, cwell], [40, 20, 20, 20]);
  await weth.connect(sponsor).deposit({ value: E(100) });
  await weth.connect(sponsor).approve(farm, MAX);
  for (const u of [alice, bob, mallory]) for (const t of [usdc, usdt, cwell, taxed]) {
    await t.mint(u, 10n ** 27n); await t.connect(u).approve(farm, MAX);
  }
  const claim = async (u, pids) => { const b = await weth.balanceOf(u); await farm.connect(u).claimMany(pids); return (await weth.balanceOf(u)) - b; };
  return { owner, sponsor, alice, bob, mallory, weth, usdc, usdt, cwell, taxed, farm, claim };
}

describe("MultiFarm", () => {
  it("splits money by pool weight and share of deposits, for tokens with 6 and 18 decimals", async () => {
    const f = await loadFixture(fixture);
    await f.farm.connect(f.alice).depositETH({ value: E(1) });
    await f.farm.connect(f.alice).deposit(1, 3_000_000n);
    await f.farm.connect(f.bob).deposit(1, 1_000_000n);
    await f.farm.connect(f.bob).deposit(2, 5_000_000n);
    await f.farm.connect(f.bob).deposit(3, 10n ** 27n);
    await f.farm.connect(f.sponsor).fund(E(10));
    await time.increase(8 * DAY);
    expect(await f.claim(f.alice, [0])).to.be.closeTo(E(4), 10n ** 9n);
    expect(await f.claim(f.alice, [1])).to.be.closeTo(E(1.5), 10n ** 9n);
    expect(await f.claim(f.bob, [1, 2, 3])).to.be.closeTo(E(4.5), 10n ** 9n);
    expect(await f.farm.earned(0, f.alice)).to.equal(0);
  });

  it("rewards never exceed the money paid in, and WETH deposits stay whole", async () => {
    const f = await loadFixture(fixture);
    await f.farm.connect(f.alice).depositETH({ value: E(5) });
    for (let i = 0; i < 6; i++) {
      await f.farm.connect(f.sponsor).fund(E(1));
      await f.farm.connect(f.bob).deposit(1 + (i % 3), 1_000_000n + BigInt(i));
      await time.increase(2 * DAY);
      if (i % 2) await f.farm.connect(f.alice).claimMany([0]);
    }
    await time.increase(30 * DAY);
    await f.farm.connect(f.bob).claimMany([1, 2, 3]);
    await f.farm.connect(f.alice).claimMany([0]);
    const paid = (await f.weth.balanceOf(f.alice)) + (await f.weth.balanceOf(f.bob));
    expect(paid).to.be.lte(E(6));
    expect(await f.weth.balanceOf(f.farm)).to.be.gte(E(5));
    await expect(f.farm.connect(f.alice).withdrawETH(E(5))).to.changeEtherBalance(f.alice, E(5));
  });

  it("the share of an empty pool is not lost: it is used in the next period", async () => {
    const f = await loadFixture(fixture);
    await f.farm.connect(f.alice).depositETH({ value: E(1) });
    await f.farm.connect(f.sponsor).fund(E(10));
    await time.increase(8 * DAY);
    expect(await f.claim(f.alice, [0])).to.be.closeTo(E(4), 10n ** 9n);
    for (const [pid, n] of [[1, 1n], [2, 1n], [3, 1n]]) await f.farm.connect(f.bob).deposit(pid, n);
    await f.farm.connect(f.mallory).roll();
    await time.increase(8 * DAY);
    const total = (await f.claim(f.alice, [0])) + (await f.claim(f.bob, [1, 2, 3]));
    expect(total).to.be.closeTo(E(6), 10n ** 9n);
  });

  it("tiny amounts cannot stretch or lower the reward rate", async () => {
    const f = await loadFixture(fixture);
    await f.farm.connect(f.sponsor).fund(E(10));
    await time.increase(3 * DAY);
    const [rate, finish] = [await f.farm.rate(), await f.farm.finish()];
    await f.farm.connect(f.sponsor).fund(1);
    await f.farm.connect(f.mallory).roll();
    expect(await f.farm.rate()).to.equal(rate);
    expect(await f.farm.finish()).to.equal(finish);
  });

  it("refuses tokens with a transfer tax and tokens that are not listed", async () => {
    const f = await loadFixture(fixture);
    await expect(f.farm.poolOf(f.taxed)).to.be.revertedWith("no pool");
    await expect(f.farm.connect(f.alice).deposit(4, 1)).to.be.reverted;
    await f.farm.proposeWeight(f.taxed, 10);
    await time.increase(2 * DAY);
    await f.farm.executeWeight(f.taxed, 10);
    await expect(f.farm.connect(f.alice).deposit(4, E(1))).to.be.revertedWith("unsupported token");
  });

  it("a new pool needs the owner and a 2-day wait, and gets no past rewards", async () => {
    const f = await loadFixture(fixture);
    const LP = await (await ethers.getContractFactory("TestERC20")).deploy("LP", 18, 0);
    await LP.mint(f.bob, E(1)); await LP.connect(f.bob).approve(f.farm, MAX);
    await f.farm.connect(f.alice).depositETH({ value: E(1) });
    await f.farm.connect(f.sponsor).fund(E(7));
    await expect(f.farm.connect(f.mallory).proposeWeight(LP, 100)).to.be.revertedWithCustomError(f.farm, "OwnableUnauthorizedAccount");
    await f.farm.proposeWeight(LP, 100);
    await expect(f.farm.executeWeight(LP, 100)).to.be.revertedWith("not ready");
    await time.increase(2 * DAY);
    await expect(f.farm.executeWeight(LP, 99)).to.be.revertedWith("not ready");
    const before = await f.farm.earned(0, f.alice);
    await f.farm.executeWeight(LP, 100);
    await f.farm.connect(f.bob).deposit(4, E(1));
    expect(await f.farm.earned(4, f.bob)).to.equal(0);
    expect(await f.farm.earned(0, f.alice)).to.be.closeTo(before, before / 10_000n);
    await time.increase(6 * DAY);
    // 5 days left x 1 WETH, weight 100 of 200.
    expect(await f.farm.earned(4, f.bob)).to.be.closeTo(E(2.5), E(0.001));
  });

  it("weight zero stops new rewards, but deposits and old rewards can still be taken out", async () => {
    const f = await loadFixture(fixture);
    await f.farm.connect(f.alice).deposit(1, 1_000_000n);
    await f.farm.connect(f.sponsor).fund(E(7));
    await f.farm.proposeWeight(f.usdc, 0);
    await time.increase(2 * DAY);
    await f.farm.executeWeight(f.usdc, 0);
    const e = await f.farm.earned(1, f.alice);
    await time.increase(DAY);
    expect(await f.farm.earned(1, f.alice)).to.equal(e);
    await f.farm.connect(f.alice).withdraw(1, 1_000_000n);
    expect(await f.usdc.balanceOf(f.alice)).to.equal(10n ** 27n);
    expect(await f.claim(f.alice, [1])).to.equal(e);
  });

  it("nobody can withdraw what belongs to others, and reentrancy is refused", async () => {
    const f = await loadFixture(fixture);
    await f.farm.connect(f.alice).depositETH({ value: E(5) });
    await expect(f.farm.connect(f.mallory).withdraw(0, 1)).to.be.revertedWithPanic(0x11);
    await expect(f.mallory.sendTransaction({ to: f.farm, value: 1 })).to.be.revertedWith("use depositETH");
    const r = await (await ethers.getContractFactory("ReentrantStaker")).deploy(f.farm);
    await r.run({ value: E(2) });
    expect(await r.reentered()).to.equal(false);
    expect(await f.weth.balanceOf(f.farm)).to.equal(E(6));
  });

  it("first budget in the constructor, the pool view, and claiming one pool", async () => {
    const f = await loadFixture(fixture);
    const g = await (await ethers.getContractFactory("MultiFarm")).deploy(f.weth, f.owner, [f.weth, f.usdc], [1, 1], { value: E(7) });
    await g.connect(f.alice).depositETH({ value: E(1) });
    let p = await g.poolInfo(0);
    expect(p.token).to.equal(await f.weth.getAddress());
    expect(p.deposited).to.equal(E(1));
    expect(p.dailyReward).to.be.closeTo(E(0.5), 10n);
    expect(await g.totalFunded()).to.equal(E(7));
    await time.increase(8 * DAY);
    const [dep, pending] = await g.userInfo(0, f.alice);
    expect(dep).to.equal(E(1));
    expect(pending).to.be.closeTo(E(3.5), E(0.001));
    await g.connect(f.alice).claim(0);
    expect(await f.weth.balanceOf(f.alice)).to.equal(pending);
    expect((await g.poolInfo(0)).dailyReward).to.equal(0);
    // The next deposit starts a new period from the empty pool's share by itself.
    await f.usdc.connect(f.alice).approve(g, MAX);
    await g.connect(f.alice).deposit(1, 1_000_000n);
    p = await g.poolInfo(1);
    expect(p.dailyReward).to.be.closeTo(E(0.25), E(0.001));
  });

  it("full deployment with Markets: 15 pools, one transaction, below 15 million gas", async () => {
    const [dep, payee, alice] = await ethers.getSigners();
    const artifacts = loadArtifacts();
    const { deployEverything } = require("../scripts/lib-markets");
    const cfg = { brand: require("../brand"), ethers, signer: dep, artifacts, recipient: payee.address, liquidityWeth: E(10), teamBps: 500, mcapThreshold: E(4000) };
    const d = await deployEverything(cfg);
    const g = await ethers.getContractAt("MultiFarm", d.multiFarm);
    const receipt = await ethers.provider.getTransactionReceipt((await ethers.provider.getBlock("latest")).transactions[0]);
    expect(receipt.gasUsed).to.be.lt(15_000_000n);
    expect(await g.poolCount()).to.equal(15);
    expect(await g.owner()).to.equal(payee.address);
    const t = new ethers.Contract(d.tusdc, artifacts.TestToken.abi, alice);
    await t.claim(); await t.approve(g, MAX);
    const pid = await g.poolOf(d.tusdc);
    await g.connect(alice).deposit(pid, 1_000_000_000n);
    await time.increase(8 * DAY);
    expect((await g.userInfo(pid, alice)).pending).to.be.gt(0);
    await g.connect(alice).claim(pid);
    await g.connect(alice).withdraw(pid, 1_000_000_000n);
    expect(await t.balanceOf(alice)).to.equal(1_000_000_000n);
  });

  it("random actions: rewards plus deposits are always covered by the contract's balance", async () => {
    const f = await loadFixture(fixture);
    const us = [f.alice, f.bob, f.mallory];
    let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 150; i++) {
      const u = us[rnd(3)], pid = rnd(4), a = BigInt(1 + rnd(1e6)) * (pid === 0 || pid === 3 ? 10n ** 10n : 1n);
      const k = rnd(5);
      if (k < 2) pid === 0 ? await f.farm.connect(u).depositETH({ value: a }) : await f.farm.connect(u).deposit(pid, a);
      else if (k === 2) { const s = (await f.farm.users(pid, u)).amount; if (s > 0n) await f.farm.connect(u).withdraw(pid, s / 2n + 1n > s ? s : s / 2n + 1n); }
      else if (k === 3) await f.farm.connect(u).claimMany([pid]);
      else await f.farm.connect(f.sponsor).fund(BigInt(1 + rnd(1e6)) * 10n ** 11n);
      await time.increase(rnd(DAY));
      if (i % 10 === 0) {
        let owed = (await f.farm.pools(0)).total;
        for (const x of us) for (let p = 0; p < 4; p++) owed += await f.farm.earned(p, x);
        expect(await f.weth.balanceOf(f.farm)).to.be.gte(owed);
      }
    }
  });
});
