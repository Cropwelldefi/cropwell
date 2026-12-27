// Runs the protocol project's deployment unchanged, then adds the trading desk, the practice assets and the token farms.
(function (root) {
  const DEAD = "0x000000000000000000000000000000000000dEaD", TOTAL = 28;
  // The trading fee and the token farms' part of it, out of 10,000. Fixed for good once deployed.
  // The site text and the tests read these two numbers, so this is the only place to change them.
  const FEES = { feeBps: 15, farmShareBps: 4000 };
  // liquidityWeth covers everything: 50% main pool, 25% test tokens, 15% practice assets, 10% farm rewards.
  async function deployEverything(cfg) {
    const { ethers, signer, artifacts, recipient, onStep = () => {} } = cfg, all = BigInt(cfg.liquidityWeth), desk = all / 4n, rwa = all * 15n / 100n, rewards = all / 10n;
    const node = typeof require === "function", base = root.ProtocolDeploy?.deployAll || (node && require("./lib-deploy.js").deployAll), farm = root.CWFarm?.addFarm || (node && require("./lib-farm.js").addFarm);
    const d = await base({ ...cfg, liquidityWeth: all - desk - rwa - rewards, onStep: (s) => onStep({ ...s, total: TOTAL }) });
    let n = 22;
    const make = async (name, args, title) => { onStep({ n: ++n, total: TOTAL, title }); const c = await new ethers.ContractFactory(artifacts[name].abi, artifacts[name].bytecode, signer).deploy(...args); await c.waitForDeployment(); return c; };
    // A separate factory with no protocol fee: the fee collector only understands the main pool.
    d.factory2 = await (await make("UniswapV2Factory", [DEAD], "Pool factory for test tokens")).getAddress();
    const p = await make("PracticeAssets", [d.weth, d.factory2, { value: rwa }], "Practice assets tSTOCK, tGOLD, tBILL");
    d.practice = await p.getAddress();
    const m = await make("Markets", [d.weth, d.factory2, d.token, d.pair, recipient, d.practice, FEES.feeBps, FEES.farmShareBps, { value: desk }], "Trading desk and test tokens tUSDC, tUSDT, tWBTC");
    d.markets = await m.getAddress(); Object.assign(d, FEES);
    d.pools = { cwell: d.pair };
    let i = 0;
    for (const k of ["tusdc", "tusdt", "twbtc", "tstock", "tgold", "tbill"]) { d[k] = await m.tokens(++i); d.pools[k] = await m.pairOf(d[k]); }
    // The main router only serves the main factory, so the other pools need their own to add liquidity.
    d.router2 = await (await make("UniswapV2Router02", [d.factory2, d.weth], "Liquidity router for the test token pools")).getAddress();
    Object.assign(d, await farm({ ethers, signer, artifacts, d, recipient, budgetWeth: rewards, onStep: (s) => onStep({ ...s, n: ++n, total: TOTAL }) }));
    // The desk made its own fee funder; this points it at the farm, once and for good.
    d.farmFunder = await m.farmFunder();
    onStep({ n: ++n, total: TOTAL, title: `Connect ${FEES.farmShareBps / 100}% of the trading fee to farm rewards` });
    await (await new ethers.Contract(d.farmFunder, artifacts.FarmFunder.abi, signer).setFarm(d.multiFarm)).wait();
    return d;
  }
  if (typeof module !== "undefined") module.exports = { deployEverything, TOTAL, FEES }; else root.CWMarkets = { deployEverything, TOTAL, FEES };
})(typeof window === "undefined" ? globalThis : window);
