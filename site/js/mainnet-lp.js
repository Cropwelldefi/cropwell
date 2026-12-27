// Adds, reads and removes Uniswap v3 liquidity, checked before anything reaches the wallet.
// Nothing here is a Cropwell contract: the wallet calls Uniswap's own position manager, and the position belongs to the user.
(function (root) {
  const POSITION = "(uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 growth0, uint256 growth1, uint128 owed0, uint128 owed1)";
  const MANAGER = [
    "function factory() view returns (address)", "function WETH9() view returns (address)", "function balanceOf(address) view returns (uint256)", "function tokenOfOwnerByIndex(address,uint256) view returns (uint256)", "function ownerOf(uint256) view returns (address)",
    `function positions(uint256) view returns ${POSITION}`,
    "function mint((address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline)) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
    "function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline)) payable returns (uint256 amount0, uint256 amount1)",
    "function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max)) payable returns (uint256 amount0, uint256 amount1)",
    "function burn(uint256) payable", "function refundETH() payable", "function unwrapWETH9(uint256,address) payable", "function sweepToken(address,uint256,address) payable", "function multicall(bytes[]) payable returns (bytes[])",
  ];
  const POOL = ["function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)", "function observe(uint32[]) view returns (int56[], uint160[])", "function tickSpacing() view returns (int24)"];
  const FACTORY = ["function getPool(address,address,uint24) view returns (address)"];
  const TOKEN = ["function balanceOf(address) view returns (uint256)", "function decimals() view returns (uint8)", "function allowance(address,address) view returns (uint256)", "function approve(address,uint256) returns (bool)"];
  const ZERO = "0x0000000000000000000000000000000000000000", MAX128 = (1n << 128n) - 1n, Q96 = 1n << 96n, SHOWN = 30, TIERS = [100, 200, 300, 400, 500, 3000, 10000];
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase(), refuse = (why) => { throw Object.assign(new Error(why), { code: "UNSAFE_LP", why }); };

  /* ---------- Uniswap v3 arithmetic ---------- */
  const STEPS = [0xfffcb933bd6fad37aa2d162d1a594001n, 0xfff97272373d413259a46990580e213an, 0xfff2e50f5f656932ef12357cf3c7fdccn, 0xffe5caca7e10e4e61c3624eaa0941cd0n, 0xffcb9843d60f6159c9db58835c926644n, 0xff973b41fa98c081472e6896dfb254c0n, 0xff2ea16466c96a3843ec78b326b52861n, 0xfe5dee046a99a2a811c461f1969c3053n, 0xfcbe86c7900a88aedcffc83b479aa3a4n, 0xf987a7253ac413176f2b074cf7815e54n, 0xf3392b0822b70005940c7a398e4b70f3n, 0xe7159475a2c29b7443b29c7fa6e889d9n, 0xd097f3bdfd2022b8845ad8f792aa5825n, 0xa9f746462d870fdf8a65dc1f90e061e5n, 0x70d869a156d2a1b890bb3df62baf32f7n, 0x31be135f97d08fd981231505542fcfa6n, 0x9aa508b5b7a84e1c677de54f3e99bc9n, 0x5d6af8dedb81196699c329225ee604n, 0x2216e584f5fa1ea926041bedfe98n, 0x48a170391f7dc42444e8fa2n];
  // The square root of the price at a tick, as in Uniswap's TickMath.
  function sqrtAt(tick) {
    const n = Math.abs(tick); let r = (n & 1) ? STEPS[0] : 1n << 128n;
    for (let i = 1; i < 20; i++) if (n & (1 << i)) r = r * STEPS[i] >> 128n;
    if (tick > 0) r = ((1n << 256n) - 1n) / r;
    return (r >> 32n) + (r % (1n << 32n) ? 1n : 0n);
  }
  const clamp = (p, a, b) => p < a ? a : p > b ? b : p, up = (x, y) => (x + y - 1n) / y;
  // The two amounts that `liquidity` stands for at a price. Rounded up for paying in, down for taking out.
  function amounts(price, a, b, liquidity, payIn) {
    const p = clamp(price, a, b), x = liquidity * Q96 * (b - p), y = liquidity * (p - a);
    return payIn ? [up(up(x, b), p), up(y, Q96)] : [x / b / p, y / Q96];
  }
  const liquidityOf = (i, amount, p, a, b) => i === 0 ? amount * p * b / Q96 / (b - p) : amount * Q96 / (p - a);
  const root18 = (x) => { let r = BigInt(Math.floor(Math.sqrt(Number(x)))); for (let i = 0; i < 8; i++) r = (r + x / r) / 2n; return r; };
  // The least that may be used or paid out if the price moves up to `bps` either way before the transaction lands.
  // `size` gives the liquidity at the moved price: fixed for a withdrawal, whatever the two amounts still allow for a deposit.
  function least(price, a, b, size, bps) {
    const at = (n) => { const p = price * root18(BigInt(n) * 10n ** 32n) / 10n ** 18n; return amounts(p, a, b, size(p)); }, [lo, hi] = [at(10000 - bps), at(10000 + bps)];
    return [0, 1].map((i) => lo[i] < hi[i] ? lo[i] : hi[i]);
  }
  const fits = (pay, a, b) => (price) => { const p = clamp(price, a, b), l = pay.map((x, i) => p === (i ? a : b) ? null : liquidityOf(i, x, p, a, b)).filter((x) => x !== null); return l.length > 1 && l[1] < l[0] ? l[1] : l[0]; };
  // factor 2 means from half to double today's price. No factor means every price.
  function range(tick, spacing, factor) {
    const top = Math.floor(887272 / spacing) * spacing; if (!factor) return [-top, top];
    const d = Math.log(factor) / Math.log(1.0001), lower = Math.floor((tick - d) / spacing) * spacing, upper = Math.ceil((tick + d) / spacing) * spacing;
    return [Math.max(lower, -top), Math.min(upper, top)];
  }
  // Impermanent loss: how much less the position is worth than simply holding the two assets,
  // in percent, when token0's price is multiplied by `move`. Trading fees are left out.
  function shortfall(price, a, b, move) {
    const n = (x) => Number(x) / 2 ** 96, [A, B] = [n(a), n(b)], hold = (p) => { const c = Math.min(Math.max(p, A), B); return [1 / c - 1 / B, c - A]; };
    const p = n(price), q = p * Math.sqrt(move), [x0, y0] = hold(p), [x1, y1] = hold(q);
    return Math.max(0, 100 * (1 - (x1 * q * q + y1) / (x0 * q * q + y0)));
  }

  /* ---------- reading ---------- */
  const contracts = ({ ethers, chain, runner }) => ({ manager: new ethers.Contract(chain.lp.manager, MANAGER, runner), factory: new ethers.Contract(chain.lp.factory, FACTORY, runner) });
  // "lp.tokens" holds tokens that only this page offers. They swing far more than the main assets, so other limits apply.
  const meta = (chain, k) => chain.tokens[k] || chain.lp.tokens?.[k], wild = (chain, pool) => !chain.tokens[pool.token];
  const sides = (chain, pool) => { const eth = chain.tokens.WETH.address, tok = meta(chain, pool.token).address, ethIs = BigInt(eth) < BigInt(tok) ? 0 : 1; return { ethIs, tokens: ethIs ? [tok, eth] : [eth, tok] }; };

  // Today's price of a listed pool, after making sure it is Uniswap's pool for these tokens.
  async function read({ ethers, chain, runner, pool }) {
    const { manager, factory } = contracts({ ethers, chain, runner }), { ethIs, tokens } = sides(chain, pool), c = new ethers.Contract(pool.address, POOL, runner);
    const [f, weth, address, slot, spacing, seen, dec] = await Promise.all([manager.factory(), manager.WETH9(), factory.getPool(...tokens, pool.fee), c.slot0(), c.tickSpacing(),
      // A pool that keeps too short a price history cannot answer this. Any other error is passed on.
      c.observe([600, 0]).catch((e) => { if (e.code === "CALL_EXCEPTION") return null; throw e; }), new ethers.Contract(tokens[1 - ethIs], TOKEN, runner).decimals()]);
    if (!same(f, chain.lp.factory) || !same(weth, chain.tokens.WETH.address) || !same(address, pool.address)) refuse("not Uniswap's pool");
    if (Number(dec) !== meta(chain, pool.token).dec) refuse("another token");
    const kept = Number(slot.feeProtocol) % 16;
    return { pool, ethIs, tokens, price: slot.sqrtPriceX96, tick: Number(slot.tick), spacing: Number(spacing), average: seen && Number(seen[0][1] - seen[0][0]) / 600, wild: wild(chain, pool), uniswapPct: kept ? 100 / kept : 0 };
  }
  // Far from the ten-minute average: the price is jumping, or someone is pushing it. The limit is about 2% for the main assets.
  // For other tokens it is about 5% for a deposit and 10% for a withdrawal, so that nobody is locked in by ordinary swings.
  const calm = (s, leaving) => {
    if (s.average === null) { if (leaving) return; refuse("no price history"); }
    if (Math.abs(s.tick - s.average) > (!s.wild ? 200 : leaving ? 1000 : 500)) refuse("price is jumping");
  };
  // Uniswap's own pools of ETH and any token, largest first. Pools with less than 1 ETH are left out, because their price is easily pushed.
  async function find({ ethers, chain, runner, address }) {
    const { factory } = contracts({ ethers, chain, runner }), weth = new ethers.Contract(chain.tokens.WETH.address, TOKEN, runner);
    const all = await Promise.all(TIERS.map(async (fee) => { const pool = await factory.getPool(address, weth.target, fee); return { fee, address: pool, eth: same(pool, ZERO) ? 0n : await weth.balanceOf(pool) }; }));
    return all.filter((p) => p.eth >= 10n ** 18n).sort((a, b) => a.eth < b.eth ? 1 : -1).map(({ fee, address }) => ({ fee, address }));
  }

  // The user's newest positions in the listed pools, with the fees waiting in each.
  async function positions({ ethers, chain, runner, me }) {
    const { manager } = contracts({ ethers, chain, runner }), n = Number(await manager.balanceOf(me)), out = [], state = {}; let other = 0, failed = 0;
    const ids = await Promise.all(Array.from({ length: Math.min(n, SHOWN) }, (_, i) => manager.tokenOfOwnerByIndex(me, n - 1 - i)));
    const all = await Promise.all(ids.map((id) => manager.positions(id)));
    for (const [i, x] of all.entries()) {
      const pool = chain.lp.pools.find((p) => { const { tokens } = sides(chain, p); return Number(x.fee) === p.fee && same(x.token0, tokens[0]) && same(x.token1, tokens[1]); });
      if (!x.liquidity && !x.owed0 && !x.owed1) continue;
      if (!pool) { if ([x.token0, x.token1].some((t) => same(t, chain.tokens.WETH.address))) other++; continue; }
      // One token that blocks transfers must not hide the user's other positions.
      try { out.push(await detail({ manager, me, id: ids[i], x, s: await (state[pool.address] ||= read({ ethers, chain, runner, pool })) })); }
      catch (e) { if (!wild(chain, pool)) throw e; failed++; }
    }
    return { list: out, more: n > SHOWN, other, failed };
  }
  async function detail({ manager, me, id, x, s }) {
    const [lower, upper] = [Number(x.tickLower), Number(x.tickUpper)], got = await manager.collect.staticCall([id, me, MAX128, MAX128], { from: me });
    return { id, state: s, lower, upper, liquidity: x.liquidity, amounts: amounts(s.price, sqrtAt(lower), sqrtAt(upper), x.liquidity), fees: [got[0], got[1]], active: s.tick >= lower && s.tick < upper };
  }

  /* ---------- plans ---------- */
  // side: which amount the user typed, "eth" or "token". The pool's price sets the other one.
  function split({ state: s, factor, side, amount }) {
    const i = side === "eth" ? s.ethIs : 1 - s.ethIs, [lower, upper] = range(s.tick, s.spacing, factor), [a, b] = [sqrtAt(lower), sqrtAt(upper)];
    const liquidity = liquidityOf(i, amount, s.price, a, b), pay = amounts(s.price, a, b, liquidity, true); pay[i] = amount;
    return { lower, upper, a, b, liquidity, pay };
  }
  async function planAdd({ ethers, chain, runner, me, pool, factor, side, amount, slippageBps }) {
    const s = await read({ ethers, chain, runner, pool }); calm(s);
    const x = split({ state: s, factor, side, amount }), min = least(s.price, x.a, x.b, fits(x.pay, x.a, x.b), slippageBps); if (!x.liquidity || x.pay.some((y) => !y)) refuse("too small");
    const token = new ethers.Contract(s.tokens[1 - s.ethIs], TOKEN, runner);
    return { kind: "add", state: s, ...x, min, slippageBps, approve: await token.allowance(me, chain.lp.manager) < x.pay[1 - s.ethIs] };
  }
  const approve = ({ ethers, chain, runner, plan }) => new ethers.Contract(plan.state.tokens[1 - plan.state.ethIs], TOKEN, runner).approve(chain.lp.manager, plan.pay[1 - plan.state.ethIs]);
  // part: percent of the position to take out; 0 only collects the fees. The Cropwell share is taken from fees, never from the deposit.
  async function planRemove({ ethers, chain, runner, me, id, part, slippageBps, feeBps }) {
    const { manager } = contracts({ ethers, chain, runner }), [x, owner] = await Promise.all([manager.positions(id), manager.ownerOf(id)]); if (!same(owner, me)) refuse("not your position");
    const pool = chain.lp.pools.find((p) => Number(x.fee) === p.fee && sides(chain, p).tokens.every((t, i) => same(t, [x.token0, x.token1][i]))); if (!pool) refuse("not a listed pool");
    const s = await read({ ethers, chain, runner, pool }), d = await detail({ manager, me, id, x, s }); if (part) calm(s, true);
    const liquidity = x.liquidity * BigInt(part) / 100n, [a, b] = [sqrtAt(d.lower), sqrtAt(d.upper)], none = [0n, 0n];
    if (!liquidity && !d.fees.some((f) => f)) refuse("nothing to take out");
    const cut = d.fees.map((f) => f * BigInt(feeBps) / 10000n), out = liquidity ? amounts(s.price, a, b, liquidity) : none, min = liquidity ? least(s.price, a, b, () => liquidity, slippageBps) : none;
    return { kind: part ? "remove" : "collect", id, state: s, part, liquidity, all: liquidity === x.liquidity, fees: d.fees, cut, out, min, slippageBps, get: out.map((y, i) => y + d.fees[i] - cut[i]), sure: min.map((y, i) => y + d.fees[i] - cut[i]) };
  }

  // The exact call, with a dry run on the network first. New positions and payouts always go to the connected account.
  async function prepare({ ethers, chain, runner, me, plan, recipient, now = Date.now() }) {
    const { manager } = contracts({ ethers, chain, runner }), { state: s } = plan, put = (name, args) => manager.interface.encodeFunctionData(name, args), deadline = BigInt(Math.floor(now / 1000) + 1200);
    let calls, value = 0n;
    if (plan.kind === "add") {
      calls = [put("mint", [[...s.tokens, s.pool.fee, plan.lower, plan.upper, ...plan.pay, ...plan.min, me, deadline]]), put("refundETH", [])]; value = plan.pay[s.ethIs];
    } else {
      const { id } = plan; calls = [];
      if (plan.cut.some((x) => x)) calls.push(put("collect", [[id, recipient, ...plan.cut]]));
      if (plan.liquidity) calls.push(put("decreaseLiquidity", [[id, plan.liquidity, ...plan.min, deadline]]));
      // Collected to the manager first, so that wrapped ETH reaches the user as plain ETH.
      calls.push(put("collect", [[id, ZERO, MAX128, MAX128]]), put("unwrapWETH9", [plan.sure[s.ethIs], me]), put("sweepToken", [s.tokens[1 - s.ethIs], plan.sure[1 - s.ethIs], me]));
      if (plan.all) calls.push(put("burn", [id]));
    }
    await manager.multicall.staticCall(calls, { value });
    return { to: chain.lp.manager, data: put("multicall", [calls]), value, gasLimit: await manager.multicall.estimateGas(calls, { value }) * 13n / 10n };
  }
  // The part of the trading fee that Uniswap keeps, by fee tier. scripts/check-pools.js compares it with every listed pool.
  const keeps = (fee) => fee <= 500 ? 1 / 4 : 1 / 6;
  // Past fees as a yearly rate (APR): one day's fees left for depositors, for each dollar in the pool, times 365.
  // It is an average over all depositors. It leaves out price losses and says nothing about the days to come. Null when a number is missing.
  const feeApr = ({ volume, money, fee, feeBps }) => volume == null || !(money > 0) ? null : volume * fee / 1e6 * (1 - keeps(fee)) * (1 - feeBps / 1e4) / money * 365;
  const api = { MANAGER, POOL, FACTORY, TOKEN, meta, wild, find, sqrtAt, amounts, least, range, shortfall, split, sides, read, positions, planAdd, planRemove, approve, prepare, keeps, feeApr };
  if (typeof module === "object") module.exports = api; else root.CWLp = api;
})(globalThis);
