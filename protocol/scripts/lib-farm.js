// One transaction, called by deployEverything(): farms for every trading desk token and its LP.
(function (root) {
  // Weights set each farm's part of the budget. The main LP gets more because it carries impermanent loss.
  const list = (d) => [
    ["ETH", d.weth, 10], ["CWELL", d.token, 10], ["tUSDC", d.tusdc, 10], ["tUSDT", d.tusdt, 10], ["tWBTC", d.twbtc, 10],
    ["CWELL-ETH LP", d.pools.cwell, 20], ["tUSDC-ETH LP", d.pools.tusdc, 10], ["tUSDT-ETH LP", d.pools.tusdt, 10], ["tWBTC-ETH LP", d.pools.twbtc, 10],
    // Practice assets exist only when PracticeAssets is deployed too.
    ...(d.tstock ? [["tSTOCK", d.tstock, 5], ["tGOLD", d.tgold, 5], ["tBILL", d.tbill, 5], ["tSTOCK-ETH LP", d.pools.tstock, 5], ["tGOLD-ETH LP", d.pools.tgold, 5], ["tBILL-ETH LP", d.pools.tbill, 5]] : []),
  ];

  // budgetWeth: testnet ETH the signer pays in as the whole starting reward budget. May be 0.
  async function addFarm({ ethers, signer, artifacts, d, recipient, liquidityWeth, budgetWeth, onStep = () => {} }) {
    const budget = budgetWeth ?? (liquidityWeth ? BigInt(liquidityWeth) / 10n : 0n);
    onStep({ title: "Deploy MultiFarm", why: "Farms for every token and LP. Rewards are limited to the budget paid in here and later additions." });
    const pools = list(d);
    const a = artifacts.MultiFarm;
    const c = await new ethers.ContractFactory(a.abi, a.bytecode, signer)
      .deploy(d.weth, recipient, pools.map((p) => p[1]), pools.map((p) => p[2]), { value: budget });
    await c.waitForDeployment();
    return { multiFarm: await c.getAddress(), multiFarmLabels: pools.map((p) => p[0]) };
  }
  if (typeof module !== "undefined") module.exports = { addFarm }; else root.CWFarm = { addFarm };
})(typeof window === "undefined" ? globalThis : window);
