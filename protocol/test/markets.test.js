const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const artifacts = require("../scripts/artifacts")();
const { deployEverything, FEES } = require("../scripts/lib-markets");
const E = (n) => ethers.parseEther(String(n)), ETH = ethers.ZeroAddress, FAR = 4102444800;

async function fixture() {
  const [dep, payee, alice, bob] = await ethers.getSigners();
  const d = await deployEverything({ brand: require("../brand"), ethers, signer: dep, artifacts, recipient: payee.address, liquidityWeth: E(100), teamBps: 500, mcapThreshold: E(400) });
  const at = (n, a) => new ethers.Contract(a, artifacts[n].abi, dep), m = at("Markets", d.markets);
  return { d, m, payee, alice, bob, cwell: at("ProjectToken", d.token), usdc: at("TestToken", d.tusdc), usdt: at("TestToken", d.tusdt), wbtc: at("TestToken", d.twbtc), weth: at("WETH9", d.weth), funder: at("FarmFunder", d.farmFunder), farm: at("MultiFarm", d.multiFarm) };
}

const FEE = BigInt(FEES.feeBps), CUT = BigInt(FEES.farmShareBps), feeOf = (x) => x * FEE / 10000n, farmPart = (fee) => fee * CUT / 10000n, mine = (fee) => fee - farmPart(fee);

describe("Markets", () => {
  it("ETH trade: exact quote, and the fee splits as configured between the recipient and the farms", async () => {
    const f = await loadFixture(fixture), [out, fee] = await f.m.quote(ETH, f.d.tusdc, E(1));
    expect(fee).to.equal(feeOf(E(1))); expect(await f.m.feeBps()).to.equal(FEE); expect(await f.m.farmShareBps()).to.equal(CUT);
    const before = await ethers.provider.getBalance(f.payee.address), w0 = await f.funder.pending();
    await expect(f.m.connect(f.alice).swap(ETH, f.d.tusdc, E(1), out, f.alice.address, FAR, { value: E(1) })).to.emit(f.m, "Trade").withArgs(f.alice.address, ETH, f.d.tusdc, E(1), out, fee);
    expect(await ethers.provider.getBalance(f.payee.address) - before).to.equal(mine(fee));
    expect(await f.funder.pending() - w0).to.equal(farmPart(fee));
    expect(await f.usdc.balanceOf(f.alice.address)).to.equal(out);
  });
  it("token trades pay the fee in the token paid, across one or two pools, and leave nothing behind", async () => {
    const f = await loadFixture(fixture), me = f.alice.address, gained = async () => await f.funder.pending() + await f.farm.totalFunded();
    for (const t of [f.usdc, f.usdt, f.wbtc]) { await t.connect(f.alice).claim(); await t.connect(f.alice).approve(f.d.markets, ethers.MaxUint256); }
    for (const [from, to] of [[f.usdc, ETH], [f.usdc, f.d.tusdt], [f.usdt, f.d.token], [f.wbtc, f.d.tusdc], [f.usdc, f.d.weth]]) {
      const x = await from.balanceOf(me) / 10n, src = await from.getAddress(), [out, fee] = await f.m.quote(src, to, x), b0 = await from.balanceOf(f.payee.address), w0 = await gained();
      await expect(f.m.connect(f.alice).swap(src, to, x, out, me, FAR)).to.emit(f.m, "Trade").withArgs(me, src, to, x, out, fee);
      expect(await from.balanceOf(f.payee.address) - b0).to.equal(mine(fee));
      expect(await gained()).to.be.gt(w0);
    }
    for (const t of [f.usdc, f.usdt, f.wbtc, f.weth, f.cwell]) expect(await t.balanceOf(f.d.markets)).to.equal(0);
    expect(await ethers.provider.getBalance(f.d.markets)).to.equal(0);
  });
  it("respects the minimum, the deadline, the value sent and known pairs", async () => {
    const f = await loadFixture(fixture), me = f.alice.address, m = f.m.connect(f.alice), [out] = await m.quote(ETH, f.d.token, E(1));
    await expect(m.swap(ETH, f.d.token, E(1), out + 1n, me, FAR, { value: E(1) })).to.be.revertedWith("price moved past your limit");
    await expect(m.swap(ETH, f.d.token, E(1), 0, me, 1, { value: E(1) })).to.be.revertedWith("expired");
    await expect(m.swap(ETH, f.d.token, E(2), 0, me, FAR, { value: E(1) })).to.be.revertedWith("wrong value");
    await expect(m.swap(f.d.tusdc, ETH, 1000, 0, me, FAR, { value: 1 })).to.be.revertedWith("wrong value");
    await expect(m.swap(ETH, f.d.weth, E(1), 0, me, FAR, { value: E(1) })).to.be.revertedWith("unknown pair");
    await expect(m.swap(ETH, f.d.farm, E(1), 0, me, FAR, { value: E(1) })).to.be.revertedWith("unknown pair");
  });
  it("a recipient that rejects ETH is paid in WETH and cannot block trading", async () => {
    const f = await loadFixture(fixture), blocked = f.d.farm; // a contract without a receive function
    const M = new ethers.ContractFactory(artifacts.Markets.abi, artifacts.Markets.bytecode, f.alice);
    const F = await new ethers.ContractFactory(artifacts.UniswapV2Factory.abi, artifacts.UniswapV2Factory.bytecode, f.alice).deploy(f.alice.address);
    const m = await M.deploy(f.d.weth, await F.getAddress(), f.d.token, f.d.pair, blocked, ETH, FEE, CUT, { value: E(3) });
    const b0 = await f.weth.balanceOf(blocked);
    await m.swap(ETH, f.d.token, E(1), 0, f.alice.address, FAR, { value: E(1) });
    expect(await f.weth.balanceOf(blocked) - b0).to.equal(mine(feeOf(E(1))));
  });
  it("practice assets trade like the others, are plainly named, and pay the same fee", async () => {
    const f = await loadFixture(fixture), me = f.alice.address;
    expect(await f.m.tokenCount()).to.equal(7);
    for (const k of ["tstock", "tgold", "tbill"]) {
      const t = new ethers.Contract(f.d[k], artifacts.TestToken.abi, f.alice);
      expect(await t.name()).to.match(/^Practice .*no value\)$/);
      await t.claim(); await t.approve(f.d.markets, ethers.MaxUint256);
      const x = await t.balanceOf(me) / 100n, [out, fee] = await f.m.quote(f.d[k], f.d.tusdc, x), b0 = await t.balanceOf(f.payee.address);
      await f.m.connect(f.alice).swap(f.d[k], f.d.tusdc, x, out, me, FAR);
      expect(await t.balanceOf(f.payee.address) - b0).to.equal(mine(fee));
      expect(await t.balanceOf(f.d.markets)).to.equal(0);
    }
    expect(await f.weth.balanceOf(f.d.practice)).to.equal(0);
  });
  it("the farms' share reaches the reward budget by itself, once a day, and pays depositors after the first budget ends", async () => {
    const f = await loadFixture(fixture), me = f.alice.address, buy = () => f.m.connect(f.alice).swap(ETH, f.d.tusdc, E(10), 0, me, FAR, { value: E(10) }), share = farmPart(feeOf(E(10)));
    const start = await f.farm.totalFunded(); await f.farm.connect(f.bob).depositETH({ value: E(1) });
    await buy(); expect(await f.funder.pending()).to.equal(share);
    await buy(); expect(await f.farm.totalFunded() - start).to.equal(share); expect(await f.funder.pending()).to.equal(share);
    await buy(); expect(await f.farm.totalFunded() - start).to.equal(share); expect(await f.funder.pending()).to.equal(share * 2n);
    await time.increase(8 * 86400); await f.farm.connect(f.bob).claim(0);
    await buy(); expect(await f.farm.totalFunded() - start).to.equal(share * 3n);
    await time.increase(86400); expect((await f.farm.userInfo(0, f.bob.address))[1]).to.be.gt(0);
  });
  it("the farm behind the fee share is fixed, anyone can pay it in, and nobody can take it out", async () => {
    const f = await loadFixture(fixture), A = f.funder.connect(f.alice);
    await expect(f.funder.setFarm(f.d.multiFarm)).to.be.revertedWith("done");
    await expect(A.setFarm(f.d.multiFarm)).to.be.revertedWith("done");
    await expect(A.flush()).to.be.revertedWith("nothing waiting");
    await f.m.connect(f.alice).swap(ETH, f.d.tusdc, E(1), 0, f.alice.address, FAR, { value: E(1) });
    const x = await f.funder.pending(); await expect(A.flush()).to.emit(f.funder, "Flushed").withArgs(x);
    expect(await f.funder.pending()).to.equal(0);
  });
  it("a deployment cannot charge more than 0.30% or split more than the whole fee", async () => {
    const f = await loadFixture(fixture), M = new ethers.ContractFactory(artifacts.Markets.abi, artifacts.Markets.bytecode, f.alice), at = (fee, cut) => M.deploy(f.d.weth, f.d.factory2, f.d.token, f.d.pair, f.payee.address, ETH, fee, cut, { value: E(3) });
    await expect(at(31, 0)).to.be.revertedWith("bad config"); await expect(at(25, 10001)).to.be.revertedWith("bad config");
  });
  it("tiny trades and a missing or failing farm never block trading", async () => {
    const f = await loadFixture(fixture), me = f.alice.address, m = f.m.connect(f.alice);
    await f.usdc.connect(f.alice).claim(); await f.usdc.connect(f.alice).approve(f.d.markets, ethers.MaxUint256);
    for (const x of [1n, 399n, 400n, 2000n, 5000n]) await m.swap(f.d.tusdc, ETH, x, 0, me, FAR);
    const F = await new ethers.ContractFactory(artifacts.UniswapV2Factory.abi, artifacts.UniswapV2Factory.bytecode, f.alice).deploy(me);
    const n = await new ethers.ContractFactory(artifacts.Markets.abi, artifacts.Markets.bytecode, f.alice).deploy(f.d.weth, await F.getAddress(), f.d.token, f.d.pair, f.payee.address, ETH, FEE, CUT, { value: E(3) });
    const g = new ethers.Contract(await n.farmFunder(), artifacts.FarmFunder.abi, f.alice), go = () => n.swap(ETH, f.d.token, E(1), 0, me, FAR, { value: E(1) });
    await go(); await go(); expect(await g.pending()).to.equal(farmPart(feeOf(E(1))) * 2n);
    await expect(g.flush()).to.be.revertedWith("no farm");
    await g.setFarm(f.d.multiFarm);
    await ethers.provider.send("hardhat_setCode", [f.d.multiFarm, "0x60006000fd"]);
    await go(); expect(await g.pending()).to.equal(farmPart(feeOf(E(1))) * 3n);
  });
  it("liquidity can be added to and removed from every test pool", async () => {
    const f = await loadFixture(fixture), me = f.alice.address, r = new ethers.Contract(f.d.router2, artifacts.UniswapV2Router02.abi, f.alice);
    for (const k of ["tusdc", "twbtc", "tstock"]) {
      const t = new ethers.Contract(f.d[k], artifacts.TestToken.abi, f.alice), lp = new ethers.Contract(f.d.pools[k], artifacts.UniswapV2Pair.abi, f.alice);
      await t.claim(); await t.approve(f.d.router2, ethers.MaxUint256); await lp.approve(f.d.router2, ethers.MaxUint256);
      await r.addLiquidityETH(f.d[k], await t.balanceOf(me), 0, 0, me, FAR, { value: E(5) });
      const x = await lp.balanceOf(me); expect(x).to.be.gt(0);
      await r.removeLiquidityETH(f.d[k], x, 0, 0, me, FAR); expect(await lp.balanceOf(me)).to.equal(0);
    }
  });
  it("test tokens can be claimed once a day; the fee address changes in two steps, by its owner only", async () => {
    const f = await loadFixture(fixture);
    await f.usdc.connect(f.alice).claim();
    await expect(f.usdc.connect(f.alice).claim()).to.be.revertedWith("already claimed today");
    await time.increase(86401); await f.usdc.connect(f.alice).claim();
    await expect(f.m.connect(f.alice).proposeRecipient(f.alice.address)).to.be.revertedWith("not recipient");
    await f.m.connect(f.payee).proposeRecipient(f.bob.address);
    await expect(f.m.connect(f.alice).acceptRecipient()).to.be.revertedWith("not pending");
    await f.m.connect(f.bob).acceptRecipient(); expect(await f.m.recipient()).to.equal(f.bob.address);
  });
});
