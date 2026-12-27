// The same deployment steps are used by the tests, the local scripts and the deploy page in the browser.
// Runs in Node (module.exports) and in the browser (window.ProtocolDeploy).
(function (root) {
  const E18 = 10n ** 18n;
  const DEAD = "0x000000000000000000000000000000000000dEaD";
  const SEED = 10n ** 15n;

  // cfg: { brand, ethers, signer, artifacts, recipient, liquidityWeth, teamBps, mcapThreshold, onStep }
  async function deployAll(cfg) {
    const { ethers, signer, artifacts, recipient, onStep = () => {} } = cfg;
    const me = await signer.getAddress();
    const out = {};
    const TOTAL = 22;
    let n = 0;

    async function deploy(key, name, args, why) {
      onStep({ n: ++n, total: TOTAL, title: `Deploy ${name}`, why });
      const a = artifacts[name];
      const c = await new ethers.ContractFactory(a.abi, a.bytecode, signer).deploy(...args);
      await c.waitForDeployment();
      out[key] = await c.getAddress();
      return c;
    }
    async function call(title, why, fn) {
      onStep({ n: ++n, total: TOTAL, title, why });
      return (await fn()).wait();
    }

    const weth = await deploy("weth", "WETH9", [], "Test WETH: ETH wrapped so that contracts can use it.");
    const token = await deploy("token", "ProjectToken", [cfg.brand.name, cfg.brand.ticker, me], "Mints 1 billion tokens once. No more can be minted.");
    const factory = await deploy("factory", "UniswapV2Factory", [me], "Swap pool factory (original Uniswap V2 code).");
    const router = await deploy("router", "UniswapV2Router02", [out.factory, out.weth], "Swap router (original Uniswap V2 code).");
    await call("Create the token/WETH pool", "Creates an empty pool.", () => factory.createPair(out.token, out.weth));
    out.pair = await factory.getPair(out.token, out.weth);
    const pair = new ethers.Contract(out.pair, artifacts.UniswapV2Pair.abi, signer);

    const collector = await deploy("collector", "FeeCollector", [out.pair, out.weth, out.token, recipient],
      "Shares out fees automatically. 30% of the protocol fee goes to the recipient address.");
    // feeTo is set before the first liquidity so that fees count from the start.
    await call("Send the protocol fee to the collector", "0.05% of volume goes to FeeCollector.", () => factory.setFeeTo(out.collector));
    await call("Lock the fee rules", "The right to change where fees go is given up for good.", () => factory.setFeeToSetter(DEAD));

    await call("Wrap ETH", "Turns ETH into WETH for the starting liquidity.", () => weth.deposit({ value: cfg.liquidityWeth }));
    const supply = 1_000_000_000n * E18;
    const team = supply * BigInt(cfg.teamBps) / 10_000n;
    await call("Let the router use the token", "Only the amount that goes into the pool.", () => token.approve(out.router, supply - team));
    await call("Let the router use WETH", "Only the amount that goes into the pool.", () => weth.approve(out.router, cfg.liquidityWeth));
    const block = await signer.provider.getBlock("latest");
    await call("Add the starting liquidity", "All tokens except the team share go into the pool.", () =>
      router.addLiquidity(out.token, out.weth, supply - team, cfg.liquidityWeth, 0, 0, me, block.timestamp + 3600));
    await call("Fee trigger", "Sends a little LP to FeeCollector so that fees can be paid out.", () => pair.transfer(out.collector, SEED));
    const lp = await pair.balanceOf(me);
    await call("Burn the remaining LP", "The starting liquidity is locked for good. Nobody can withdraw it.", () => pair.transfer(DEAD, lp));

    await deploy("oracle", "PairOracle", [out.pair, out.token], "30-minute average price, which resists short manipulation.");
    await deploy("farm", "RewardPool", [out.pair, out.weth, out.token, out.collector], "LP farm: receives 40% of the protocol fee.");
    await deploy("staking", "RewardPool", [out.token, out.weth, out.token, out.collector], "Token staking: receives 30% of the protocol fee.");
    await call("Connect the fee collector", "Works only once. After this, where rewards go is permanent.", () => collector.initialize(out.farm, out.staking));
    await deploy("vault", "YieldVault", [out.farm, out.router, out.oracle, out.weth, out.token], "Vault that compounds LP rewards automatically.");
    await deploy("takeProfit", "TeamTakeProfit", [out.token, out.weth, out.router, out.oracle, recipient, cfg.mcapThreshold],
      "Locks the team share with a public schedule and sale threshold.");
    await call("Lock the team share", "Sends the whole team share to the lock contract.", () => token.transfer(out.takeProfit, team));
    await deploy("autopilot", "Autopilot", [out.oracle, out.collector, out.vault, out.takeProfit], "One button for every routine task.");
    return out;
  }

  const names = ["WETH9", "ProjectToken", "UniswapV2Factory", "UniswapV2Router02", "UniswapV2Pair", "FeeCollector", "PairOracle",
    "RewardPool", "YieldVault", "TeamTakeProfit", "Autopilot"];
  const api = { deployAll, names, SEED };
  if (typeof module !== "undefined") module.exports = api;
  else root.ProtocolDeploy = api;
})(typeof window === "undefined" ? globalThis : window);
