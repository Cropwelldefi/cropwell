// Checks a quote before the wallet is asked to sign it. The quote comes from a server, so it is not trusted:
// the calldata itself must pay out to the user, in the right token, with at least the minimum shown on screen.
(function (root) {
  const EXEC = "function exec(address operator, address token, uint256 amount, address target, bytes data) payable returns (bytes)";
  const EXECUTE = "function execute((address recipient, address buyToken, uint256 minAmountOut) slippage, bytes[] actions, bytes32 zid) payable returns (bool)";
  const ZERO = "0x0000000000000000000000000000000000000000";
  const same = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

  // want: { sell, buy, amount (bigint), slippageBps, taker, feeToken }. feeToken is the paid token unless stated. Returns the settler that must still pass isGenuine().
  function checkQuote({ ethers, config, want, quote }) {
    const fail = (why) => { throw Object.assign(new Error("Quote refused: " + why), { code: "UNSAFE_QUOTE" }); };
    const tx = quote.transaction || fail("no transaction"), native = same(want.sell, config.native), fee = quote.fees?.integratorFee;
    if (!same(quote.sellToken, want.sell) || !same(quote.buyToken, want.buy) || BigInt(quote.sellAmount) !== want.amount) fail("it is for a different trade");
    const min = BigInt(quote.minBuyAmount), out = BigInt(quote.buyAmount);
    // One extra hundredth of a percent for rounding.
    if (min <= 0n || min > out || min < out * BigInt(10000 - want.slippageBps - 1) / 10000n) fail("the minimum is below your slippage limit");
    if (!fee || !same(fee.token, want.feeToken || want.sell)) fail("the project fee is missing or in another token");
    const bps = quote.feeBps ?? config.fee.bps;
    if (![config.fee.bps, ...config.holderTiers.map((t) => t[1])].includes(bps) || bps > config.fee.bps) fail("the project fee is not a published one");
    // A fee in the received token is a share of the output before fees. 0x rounds on the way there, so a millionth of the fee is allowed on top.
    const taken = BigInt(fee.amount), zero = quote.fees.zeroExFee, paid = same(fee.token, want.sell), base = paid ? want.amount : out + taken + (zero && same(zero.token, fee.token) ? BigInt(zero.amount) : 0n);
    const most = base * BigInt(Math.round(bps * 100)) / 1000000n; if (taken > most + (paid ? 0n : most / 1000000n) + 1n) fail("the project fee is higher than stated");
    if (BigInt(tx.value || 0) !== (native ? want.amount : 0n)) fail("it sends a different amount of ETH");

    let settler = tx.to, data = tx.data;
    if (same(tx.to, config.allowanceHolder)) {
      let x; try { x = new ethers.Interface([EXEC]).decodeFunctionData("exec", data); } catch { fail("unknown call"); }
      if (!same(x.operator, x.target)) fail("operator and target differ");
      if (native ? !(x.amount === 0n || same(x.token, ZERO) || same(x.token, config.native)) : !same(x.token, want.sell) || x.amount > want.amount) fail("it takes a different token or amount");
      settler = x.target; data = x.data;
    } else if (!native) fail("unknown contract");
    let s; try { s = new ethers.Interface([EXECUTE]).decodeFunctionData("execute", data).slippage; } catch { fail("unknown swap call"); }
    if (!same(s.recipient, want.taker)) fail("the payout goes to another address");
    if (!same(s.buyToken, want.buy)) fail("it pays out another token");
    if (s.minAmountOut < min) fail("the contract's minimum is lower than the one shown");
    if (!data.toLowerCase().includes(config.fee.recipient.slice(2).toLowerCase())) fail("the fee recipient is not the published one");
    return { settler, min, out };
  }

  // 0x's on-chain registry holds the current and the previous contract for taker-submitted swaps (feature 2) and for bridging (feature 5).
  async function isGenuine({ ethers, config, provider, settler, feature = 2 }) {
    const reg = new ethers.Contract(config.settlerRegistry, ["function ownerOf(uint256) view returns (address)", "function prev(uint128) view returns (address)"], provider);
    for (const read of [() => reg.ownerOf(feature), () => reg.prev(feature)]) { try { if (same(await read(), settler)) return true; } catch { /* reverts while 0x has paused that contract */ } }
    return false;
  }
  const api = { checkQuote, isGenuine, EXEC, EXECUTE };
  if (typeof module === "object") module.exports = api; else root.CWVerify = api;
})(globalThis);
