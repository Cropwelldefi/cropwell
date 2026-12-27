const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { deployAll, SEED } = require("../scripts/lib-deploy");
const loadArtifacts = require("../scripts/artifacts");

const E = (n) => ethers.parseEther(String(n));
const DAY = 86400;
const DEAD = "0x000000000000000000000000000000000000dEaD";

async function fixture() {
  const [deployer, payee, alice, bob, mallory] = await ethers.getSigners();
  const artifacts = loadArtifacts();
  let steps = [];
  const a = await deployAll({
    brand: require("../brand"), ethers, signer: deployer, artifacts, recipient: payee.address,
    liquidityWeth: E(100), teamBps: 500, mcapThreshold: E(400), onStep: (s) => steps.push(s),
  });
  const at = (n, addr) => new ethers.Contract(addr, artifacts[n].abi, deployer);
  const c = {
    weth: at("WETH9", a.weth), token: at("ProjectToken", a.token), factory: at("UniswapV2Factory", a.factory),
    router: at("UniswapV2Router02", a.router), pair: at("UniswapV2Pair", a.pair), collector: at("FeeCollector", a.collector),
    farm: at("RewardPool", a.farm), staking: at("RewardPool", a.staking), vault: at("YieldVault", a.vault),
    oracle: at("PairOracle", a.oracle), tp: at("TeamTakeProfit", a.takeProfit), auto: at("Autopilot", a.autopilot),
  };
  const dl = async () => (await time.latest()) + 3600;
  const buy = async (u, eth) => c.router.connect(u).swapExactETHForTokens(0, [a.weth, a.token], u.address, await dl(), { value: E(eth) });
  const sell = async (u, amt) => {
    await c.token.connect(u).approve(a.router, amt);
    return c.router.connect(u).swapExactTokensForTokens(amt, 0, [a.token, a.weth], u.address, await dl());
  };
  // Buy, then add liquidity; returns the LP received.
  const lp = async (u, eth) => {
    await buy(u, eth);
    const t = await c.token.balanceOf(u.address);
    await c.token.connect(u).approve(a.router, t);
    await c.router.connect(u).addLiquidityETH(a.token, t, 0, 0, u.address, await dl(), { value: E(eth * 3) });
    return c.pair.balanceOf(u.address);
  };
  const volume = async (u, rounds, eth) => {
    for (let i = 0; i < rounds; i++) {
      const before = await c.token.balanceOf(u.address);
      await buy(u, eth);
      await sell(u, (await c.token.balanceOf(u.address)) - before);
    }
  };
  const warm = async () => { await time.increase(1801); await c.oracle.update(); };
  return { a, ...c, deployer, payee, alice, bob, mallory, dl, buy, sell, lp, volume, warm, steps };
}

describe("Launch", () => {
  it("fixed supply; the deployer keeps no tokens, LP or admin rights", async () => {
    const f = await loadFixture(fixture);
    expect(await f.token.totalSupply()).to.equal(E(1_000_000_000));
    expect(await f.token.balanceOf(f.deployer.address)).to.equal(0);
    expect(await f.pair.balanceOf(f.deployer.address)).to.equal(0);
    expect(await f.token.balanceOf(f.a.takeProfit)).to.equal(E(50_000_000));
    expect(await f.factory.feeTo()).to.equal(f.a.collector);
    expect(await f.factory.feeToSetter()).to.equal(DEAD);
    await expect(f.factory.setFeeTo(f.deployer.address)).to.be.reverted;
    await expect(f.collector.initialize(f.a.farm, f.a.staking)).to.be.revertedWith("done");
    expect(f.steps.length).to.equal(f.steps[0].total);
  });
});

describe("Fees and rewards", () => {
  it("the swap fee splits 40/30/30 and the project's part goes straight to the recipient", async () => {
    const f = await loadFixture(fixture);
    // Small trades (2% of the pool): V2 measures the fee by the growth of sqrt(k), so large trades
    // that move the price give a protocol fee slightly below 0.05%.
    await f.volume(f.bob, 100, 2);
    const tx = f.collector.connect(f.mallory).distribute();
    await tx;
    for (const t of [f.weth, f.token]) {
      const farm = await t.balanceOf(f.a.farm), st = await t.balanceOf(f.a.staking), me = await t.balanceOf(f.payee.address);
      const sum = farm + st + me;
      expect(farm).to.be.closeTo(sum * 40n / 100n, 10n);
      expect(st).to.be.closeTo(sum * 30n / 100n, 10n);
      expect(me).to.be.closeTo(sum * 30n / 100n, 10n);
    }
    // WETH volume ~400; protocol fee 0.05% = ~0.2 WETH in value, split evenly over two assets.
    const wethFees = (await f.weth.balanceOf(f.payee.address)) * 100n / 30n;
    expect(wethFees).to.be.closeTo(E("0.1"), E("0.003"));
  });

  it("payouts keep working again and again, at most once a day", async () => {
    const f = await loadFixture(fixture);
    for (let i = 0; i < 4; i++) {
      await f.volume(f.bob, 2, 20);
      const before = await f.weth.balanceOf(f.payee.address);
      await f.collector.distribute();
      expect(await f.weth.balanceOf(f.payee.address)).to.be.gt(before);
      await expect(f.collector.distribute()).to.be.revertedWith("too soon");
      await time.increase(DAY);
    }
    expect(await f.pair.balanceOf(f.a.collector)).to.be.gte(SEED * 9n / 10n);
  });

  it("rewards are proportional, and a time without depositors loses none", async () => {
    const f = await loadFixture(fixture);
    await f.buy(f.alice, 1);
    const amt = (await f.token.balanceOf(f.alice.address)) / 4n;
    await f.token.connect(f.alice).transfer(f.bob.address, amt);
    await f.volume(f.mallory, 10, 20);
    await f.collector.distribute();
    const total = await f.weth.balanceOf(f.a.staking);
    await time.increase(3 * DAY); // nobody is staking
    await f.token.connect(f.alice).approve(f.a.staking, amt * 3n);
    await f.staking.connect(f.alice).stake(amt * 3n);
    await f.token.connect(f.bob).approve(f.a.staking, amt);
    await f.staking.connect(f.bob).stake(amt);
    await time.increase(8 * DAY);
    const b0 = await f.weth.balanceOf(f.bob.address);
    await f.staking.connect(f.alice).exit();
    await f.staking.connect(f.bob).exit();
    const al = await f.weth.balanceOf(f.alice.address), bo = (await f.weth.balanceOf(f.bob.address)) - b0;
    expect(al + bo).to.be.closeTo(total, total / 1000n);
    expect(al).to.be.closeTo(total * 3n / 4n, total / 500n);
    expect(await f.staking.totalStaked()).to.equal(0);
  });

  it("only FeeCollector can add rewards; changing the recipient takes two steps", async () => {
    const f = await loadFixture(fixture);
    await expect(f.farm.connect(f.mallory).notifyReward(f.a.weth, 1)).to.be.revertedWith("not distributor");
    await expect(f.collector.connect(f.mallory).proposeRecipient(f.mallory.address)).to.be.revertedWith("not recipient");
    await f.collector.connect(f.payee).proposeRecipient(f.alice.address);
    await expect(f.collector.connect(f.mallory).acceptRecipient()).to.be.revertedWith("not pending");
    await f.collector.connect(f.alice).acceptRecipient();
    expect(await f.collector.recipient()).to.equal(f.alice.address);
  });
});

describe("Vault", () => {
  async function inVault() {
    const f = await loadFixture(fixture);
    const lp = await f.lp(f.alice, 5);
    await f.pair.connect(f.alice).approve(f.a.vault, lp);
    await f.vault.connect(f.alice).deposit(lp, f.alice.address);
    await f.volume(f.bob, 10, 20);
    await f.collector.distribute();
    await time.increase(3 * DAY);
    await f.warm();
    return { ...f, aliceLp: lp };
  }

  it("compounding adds LP, and depositors withdraw more than they put in", async () => {
    const f = await inVault();
    await f.vault.connect(f.mallory).compound();
    await time.increase(DAY);
    await f.vault.connect(f.alice).redeem(await f.vault.balanceOf(f.alice.address), f.alice.address, f.alice.address);
    expect(await f.pair.balanceOf(f.alice.address)).to.be.gt(f.aliceLp);
  });

  it("depositing and withdrawing around a compound makes no profit", async () => {
    const f = await inVault();
    const lp = await f.lp(f.mallory, 5);
    await time.increase(1801); await f.oracle.update();
    await f.pair.connect(f.mallory).approve(f.a.vault, lp);
    await f.vault.connect(f.mallory).deposit(lp, f.mallory.address);
    await f.vault.compound();
    await f.vault.connect(f.mallory).redeem(await f.vault.balanceOf(f.mallory.address), f.mallory.address, f.mallory.address);
    const got = await f.pair.balanceOf(f.mallory.address);
    expect(got - lp).to.be.lte(lp / 1_000_000n);
  });

  it("refuses to compound while the price is being manipulated", async () => {
    const f = await inVault();
    await f.buy(f.mallory, 30);
    await expect(f.vault.compound()).to.be.revertedWith("price moved");
  });

  it("a first-depositor inflation attack costs the attacker, not the victim", async () => {
    const f = await loadFixture(fixture);
    const lp = await f.lp(f.mallory, 5);
    const victim = await f.lp(f.alice, 1);
    await f.pair.connect(f.mallory).approve(f.a.vault, lp);
    await f.vault.connect(f.mallory).deposit(1, f.mallory.address);
    await f.pair.connect(f.mallory).transfer(f.a.vault, lp - 1n);
    await f.pair.connect(f.alice).approve(f.a.vault, victim);
    await f.vault.connect(f.alice).deposit(victim, f.alice.address);
    const worth = await f.vault.previewRedeem(await f.vault.balanceOf(f.alice.address));
    expect(worth).to.be.closeTo(victim, victim / 1000n);
  });
});

describe("Team sales", () => {
  const CLIFF = 180 * DAY;

  it("cannot sell before 180 days, even when the market cap is reached", async () => {
    const f = await loadFixture(fixture);
    await f.buy(f.alice, 200);
    await f.warm();
    await f.warm();
    expect(await f.tp.marketCap()).to.be.gt(E(400));
    await expect(f.tp.connect(f.payee).execute()).to.be.revertedWith("nothing sellable");
  });

  it("cannot sell below the market cap threshold", async () => {
    const f = await loadFixture(fixture);
    await time.increase(CLIFF + 100 * DAY);
    await f.warm();
    await expect(f.tp.connect(f.payee).execute()).to.be.revertedWith("below threshold");
  });

  it("a brief price spike cannot trigger a sale", async () => {
    const f = await loadFixture(fixture);
    await time.increase(CLIFF + 100 * DAY);
    await f.warm();
    await f.buy(f.mallory, 300);
    await expect(f.tp.connect(f.mallory).execute()).to.be.revertedWith("below threshold");
  });

  it("sells in steps: at most 0.5% of the pool a day, WETH straight to the recipient", async () => {
    const f = await loadFixture(fixture);
    await f.buy(f.alice, 200);
    await time.increase(CLIFF + 100 * DAY);
    await f.warm(); await f.warm();
    const [reserve] = await f.oracle.reserves();
    const b = await f.weth.balanceOf(f.payee.address);
    await f.tp.connect(f.mallory).execute();
    expect(await f.tp.sold()).to.equal(reserve * 50n / 10_000n);
    expect(await f.weth.balanceOf(f.payee.address)).to.be.gt(b);
    expect(await f.weth.balanceOf(f.mallory.address)).to.equal(0);
    await expect(f.tp.execute()).to.be.revertedWith("nothing sellable");
    await time.increase(DAY);
    await f.tp.execute();
  });

  it("the vesting schedule cannot be exceeded, and the rest can be withdrawn only after 3 years", async () => {
    const f = await loadFixture(fixture);
    const start = await f.tp.start();
    await time.increaseTo(start + BigInt(CLIFF + 270 * DAY));
    expect(await f.tp.vested()).to.be.closeTo(E(25_000_000), E(100));
    await expect(f.tp.connect(f.payee).withdrawAfterFinal()).to.be.revertedWith("locked");
    await time.increaseTo(start + BigInt(1095 * DAY));
    await expect(f.tp.connect(f.mallory).withdrawAfterFinal()).to.be.revertedWith("not recipient");
    await f.tp.connect(f.payee).withdrawAfterFinal();
    expect(await f.token.balanceOf(f.payee.address)).to.equal(E(50_000_000));
  });
});

describe("Autopilot", () => {
  it("runs everything that is due and skips what is not", async () => {
    const f = await loadFixture(fixture);
    const lp = await f.lp(f.alice, 5);
    await f.pair.connect(f.alice).approve(f.a.vault, lp);
    await f.vault.connect(f.alice).deposit(lp, f.alice.address);
    await f.volume(f.bob, 5, 20);
    await time.increase(3601);
    await expect(f.auto.connect(f.mallory).run()).to.emit(f.auto, "Ran").withArgs(true, true, false);
    await time.increase(DAY);
    await expect(f.auto.connect(f.mallory).run()).to.emit(f.auto, "Ran").withArgs(true, true, false);
    for (const t of [f.weth, f.token]) expect(await t.balanceOf(f.a.autopilot)).to.equal(0);
  });
});
