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

  // Many reads in one request, through Multicall3: the same address on both networks. A read that fails gives null.
  const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11", MULTI = ["function aggregate3((address target, bool allowFailure, bytes callData)[]) view returns ((bool success, bytes returnData)[])"];
  async function many({ ethers, runner, calls }) {
    if (!calls.length) return [];
    const parts = calls.map(([to, abi, args = []]) => { const i = new ethers.Interface([abi]), f = i.fragments[0]; return { to, i, f, data: i.encodeFunctionData(f, args) }; });
    const out = await new ethers.Contract(MULTICALL, MULTI, runner).aggregate3(parts.map((x) => [x.to, true, x.data]));
    return parts.map((x, n) => { try { return out[n].success ? x.i.decodeFunctionResult(x.f, out[n].returnData)[0] : null; } catch { return null; } });
  }
  // How much more each vault can take now. A deposit goes straight into the one market its manager chose, and the vault refuses it above the limits set for
  // that market, its collateral and the adapter: a fixed amount, and a share of the whole vault. null: no such limit, or it could not be read.
  const LIMITS = ["function totalAssets() view returns (uint256)", "function liquidityAdapter() view returns (address)", "function liquidityData() view returns (bytes)"], CAPS = ["allocation", "absoluteCap", "relativeCap"].map((n) => `function ${n}(bytes32) view returns (uint256)`), ONE = 10n ** 18n;
  const MARKET = "tuple(address,address,address,address,uint256)";
  async function rooms({ ethers, runner, vaults }) {
    const abi = ethers.AbiCoder.defaultAbiCoder(), id = (types, values) => ethers.keccak256(abi.encode(types, values)), first = await many({ ethers, runner, calls: vaults.flatMap((v) => LIMITS.map((f) => [v.address, f])) });
    const ids = vaults.map((_, n) => {
      const [total, adapter, data] = first.slice(3 * n); if (total == null || !adapter || adapter === ethers.ZeroAddress || data == null) return [];
      const own = id(["string", "address"], ["this", adapter]); if (ethers.dataLength(data) !== 160) return [own];
      const market = [...abi.decode([MARKET], data)[0]]; return [own, id(["string", "address"], ["collateralToken", market[1]]), id(["string", "address", MARKET], ["this/marketParams", adapter, market])];
    });
    const caps = await many({ ethers, runner, calls: ids.flatMap((l, n) => l.flatMap((x) => CAPS.map((f) => [vaults[n].address, f, [x]]))) }); let at = 0;
    return ids.map((l, n) => l.reduce((room, _) => {
      const [used, most, share] = caps.slice(at, at += 3); if (used == null || most == null || share == null) return room;
      const part = first[3 * n] * share / ONE, top = share < ONE && part < most ? part : most, left = more(top, used); return room == null || left < room ? left : room;
    }, null));
  }
  const api = { VAULT, TOKEN, FACTORY, many, rooms, read, planDeposit, planWithdraw, approve, wrap, unwrap, prepare };
  if (typeof module === "object") module.exports = api; else root.CWVault = api;
})(globalThis);
