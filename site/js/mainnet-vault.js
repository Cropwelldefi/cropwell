// Deposits into and withdrawals from a Morpho Vault V2, checked before anything reaches the wallet.
// Nothing here is a Cropwell contract: the user's wallet calls the vault directly, and only the user is ever paid.
(function (root) {
  const VAULT = [
    "function asset() view returns (address)", "function decimals() view returns (uint8)", "function balanceOf(address) view returns (uint256)",
    "function performanceFee() view returns (uint96)", "function managementFee() view returns (uint96)",
    "function previewDeposit(uint256) view returns (uint256)", "function previewRedeem(uint256) view returns (uint256)", "function previewWithdraw(uint256) view returns (uint256)",
    "function deposit(uint256,address) returns (uint256)", "function withdraw(uint256,address,address) returns (uint256)", "function redeem(uint256,address,address) returns (uint256)",
  ];
  const TOKEN = ["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)", "function approve(address,uint256) returns (bool)"];
  const WETH = ["function deposit() payable", "function withdraw(uint256)"];
  const FACTORY = ["function isVaultV2(address) view returns (bool)"];
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase(), refuse = (why) => { throw Object.assign(new Error(why), { code: "UNSAFE_VAULT", why }); };
  // At most 0.1% may be lost between putting money in and the amount the vault says it is worth.
  const near = (got, want) => got * 1000n >= want * 999n;
  const contracts = ({ ethers, chain, runner }) => { const v = chain.vault; return { vault: new ethers.Contract(v.address, VAULT, runner), token: new ethers.Contract(chain.tokens[v.asset].address, TOKEN, runner), factory: new ethers.Contract(v.factory, FACTORY, runner) }; };

  const more = (want, have) => want > have ? want - have : 0n;

  // What the vault holds for `me`, after making sure it is the vault the settings describe.
  async function read({ ethers, chain, runner, me }) {
    const { vault, token, factory } = contracts({ ethers, chain, runner });
    const [genuine, asset, dec, perf, yearly, shares, wallet] = await Promise.all([factory.isVaultV2(chain.vault.address), vault.asset(), vault.decimals(), vault.performanceFee(), vault.managementFee(), vault.balanceOf(me), token.balanceOf(me)]);
    if (!genuine) refuse("not made by Morpho's factory");
    if (!same(asset, chain.tokens[chain.vault.asset].address)) refuse("holds another token");
    if (Number(dec) !== 18) refuse("unexpected decimals");
    // ETH counts too when the vault takes WETH, because one can be turned into the other.
    const eth = chain.vault.asset === "WETH" && runner.provider ? await runner.provider.getBalance(me) : 0n;
    return { shares, wallet, eth, worth: shares ? await vault.previewRedeem(shares) : 0n, perfPct: Number(perf) / 1e16, yearlyPct: Number(yearly) * 31536000 / 1e16 };
  }
  async function planDeposit({ ethers, chain, runner, me, amount }) {
    const { vault, token } = contracts({ ethers, chain, runner }), shares = await vault.previewDeposit(amount), back = await vault.previewRedeem(shares);
    if (!shares || !near(back, amount)) refuse("would be worth less at once");
    return { kind: "deposit", amount, shares, back, approve: await token.allowance(me, chain.vault.address) < amount, wrap: chain.vault.asset === "WETH" ? more(amount, await token.balanceOf(me)) : 0n };
  }
  // Taking everything out redeems the shares, so that no dust stays behind.
  async function planWithdraw({ ethers, chain, runner, me, amount }) {
    const { vault } = contracts({ ethers, chain, runner }), shares = await vault.balanceOf(me), worth = shares ? await vault.previewRedeem(shares) : 0n;
    if (!amount || amount > worth) refuse("more than the deposit");
    if (amount === worth) return { kind: "redeem", amount, shares };
    const cost = await vault.previewWithdraw(amount); if (cost > shares || !near(await vault.previewRedeem(cost), amount) || !near(amount, await vault.previewRedeem(cost))) refuse("would cost too much");
    return { kind: "withdraw", amount, shares: cost };
  }
  const approve = ({ ethers, chain, runner, amount }) => contracts({ ethers, chain, runner }).token.approve(chain.vault.address, amount);
  // ETH into WETH and back, one for one, at the network's own WETH contract.
  const weth = ({ ethers, chain, runner }) => new ethers.Contract(chain.tokens.WETH.address, WETH, runner);
  const wrap = ({ amount, ...at }) => weth(at).deposit({ value: amount }), unwrap = ({ amount, ...at }) => weth(at).withdraw(amount);
  // The exact call, with a dry run on the network first. Receiver and owner are always the connected account.
  async function prepare({ ethers, chain, runner, me, plan }) {
    const { vault } = contracts({ ethers, chain, runner }), { kind, amount, shares } = plan;
    const [name, args] = kind === "deposit" ? ["deposit", [amount, me]] : kind === "redeem" ? ["redeem", [shares, me, me]] : ["withdraw", [amount, me, me]];
    const out = await vault[name].staticCall(...args);
    if (kind === "deposit" ? !near(out, shares) : kind === "redeem" ? !near(out, amount) : !near(shares, out)) refuse("the price moved");
    return { to: chain.vault.address, data: vault.interface.encodeFunctionData(name, args), value: 0n, gasLimit: await vault[name].estimateGas(...args) * 13n / 10n };
  }
  const api = { VAULT, TOKEN, FACTORY, read, planDeposit, planWithdraw, approve, wrap, unwrap, prepare };
  if (typeof module === "object") module.exports = api; else root.CWVault = api;
})(globalThis);
