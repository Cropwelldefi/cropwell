// Checks a bridge quote before the wallet is asked to sign it. The quote comes from a server, so it is not trusted.
// The transaction may only do this with the user's money: pay the stated project fee, pay 0x's fee, swap the rest once
// into another listed asset for a guaranteed minimum, and hand everything to Relay's deposit contract in the user's own name.
(function (root) {
  const EXEC = "function exec(address operator, address token, uint256 amount, address target, bytes data) payable returns (bytes)";
  // Source: github.com/0xProject/0x-settler, src/bridge (BridgeSettler, feature 5 in 0x's registry).
  const SETTLER = ["function execute(bytes[] actions, bytes32 zid) payable returns (bool)", "function TRANSFER_FROM(address recipient, ((address token, uint256 amount) permitted, uint256 nonce, uint256 deadline) permit, bytes sig)", "function BASIC(address token, uint256 ppm, address pool, uint256 offset, bytes data)", "function SETTLER_SWAP(address token, uint256 amount, address settler, bytes data)"];
  const SWAP = "function execute((address recipient, address buyToken, uint256 minAmountOut) slippage, bytes[] actions, bytes32 zid) payable returns (bool)";
  const PAY = ["function transfer(address to, uint256 amount)"];
  // Source: docs.relay.link, EVM Depository.
  const DEPOSIT = ["function depositNative(address depositor, bytes32 id) payable", "function depositErc20(address depositor, address token, uint256 amount, bytes32 id)"];
  const FEATURE = 5, ZEROX_MAX_PPM = 2000n, ALL = 1000000n;
  const same = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

  const net = (config, id) => Object.hasOwn(config.bridge.nets, String(id)) ? config.bridge.nets[id] : null, asset = (n, sym) => n && Object.hasOwn(n.tokens, sym) ? n.tokens[sym] : null;
  // What is sent and what arrives. Null when the pair is not offered. Solana can only receive.
  function plan(config, { chain, from, dest, to }) {
    const a = net(config, chain), b = net(config, dest), sell = asset(a, from), buy = asset(b, to);
    return sell && buy && !a.solana && String(chain) !== String(dest) ? { here: a, there: b, sell, buy } : null;
  }
  const depository = (config, n) => n.depository || config.bridge.depository;
  // The coin that pays for transactions.
  const coin = (n) => Object.keys(n.tokens)[0];
  // What arrives first on another network: the same kind of asset where there is one, or else a dollar coin.
  const match = (config, chain, from, dest) => { const t = net(config, dest).tokens, kind = net(config, chain).tokens[from].kind; return Object.keys(t).find((k) => t[k].kind === kind) || Object.keys(t).find((k) => t[k].kind === "USD"); };
  // Share of the value that is lost. usd: { from, to }, the price of each asset, needed only when they are of different kinds.
  function costPct(paid, out, sell, buy, usd) {
    const rate = sell.kind === buy.kind ? 1 : usd?.from > 0 && usd?.to > 0 ? usd.from / usd.to : NaN;
    return 100 * (1 - (Number(out) / 10 ** buy.dec) / (Number(paid) / 10 ** sell.dec * rate));
  }

  /* ---------- Solana addresses ---------- */
  const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz", P = 2n ** 255n - 19n, mod = (x) => ((x % P) + P) % P;
  const pow = (b, e) => { let r = 1n; for (b = mod(b); e; e >>= 1n) { if (e & 1n) r = mod(r * b); b = mod(b * b); } return r; };
  // True for 32 bytes in base58 that are a point on the ed25519 curve, as every ordinary wallet address is.
  // A mistyped address passes the first part often and the second about half of the time, so the page also looks the account up.
  function isSolana(text) {
    if (typeof text !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return false;
    let n = 0n; for (const c of text) n = n * 58n + BigInt(B58.indexOf(c));
    const zeros = text.match(/^1*/)[0].length, hex = n ? n.toString(16) : ""; if (zeros + Math.ceil(hex.length / 2) !== 32) return false;
    const bytes = hex.padStart(64, "0").match(/../g).reverse().join(""), y = BigInt("0x" + bytes) & (2n ** 255n - 1n); if (y >= P) return false;
    const d = mod(-121665n * pow(121666n, P - 2n)), yy = mod(y * y), xx = mod((yy - 1n) * pow(mod(d * yy + 1n), P - 2n));
    return xx === 0n ? false : pow(xx, (P - 1n) / 2n) === 1n;
  }

  // want: { chain, from, dest, to, amount (bigint), taker }. Returns the settler, which must still pass isGenuine(..., feature), and
  // the contract that swaps on the way, if there is one, which must pass isGenuine() as a swap contract.
  function checkRoute({ ethers, config, want, quote }) {
    const fail = (why) => { throw Object.assign(new Error("Quote refused: " + why), { code: "UNSAFE_QUOTE", why }); };
    const p = plan(config, want) || fail("this pair is not offered"), sell = p.sell.address, native = same(sell, config.native), tx = quote.transaction || fail("no transaction");
    if (String(quote.originChainId) !== String(want.chain) || String(quote.destinationChainId) !== String(want.dest) || !same(quote.sellToken, sell) || !(p.there.solana ? quote.buyToken === p.buy.address : same(quote.buyToken, p.buy.address)) || BigInt(quote.sellAmount) !== want.amount) fail("it is for a different transfer");
    const out = BigInt(quote.buyAmount), min = BigInt(quote.minBuyAmount);
    // Two swaps' slippage, and a quarter of a percent because Relay's fixed costs weigh more on the smaller amount.
    if (min <= 0n || min > out || min < out * BigInt(10000 - 2 * config.bridge.slippageBps - 25) / 10000n) fail("the minimum is too low");
    if (!(costPct(want.amount, min, p.sell, p.buy, quote.usd) <= config.bridge.maxCostPct)) fail("too expensive");
    if (!same(tx.to, config.allowanceHolder)) fail("unknown contract");
    if (BigInt(tx.value || 0) !== (native ? want.amount : 0n)) fail("it sends a different amount of the network's coin");

    const read = (abi, name, data) => { try { return new ethers.Interface(abi).decodeFunctionData(name, data); } catch { return null; } };
    const x = read([EXEC], "exec", tx.data) || fail("unknown call");
    if (!same(x.operator, x.target)) fail("operator and target differ");
    if (!same(x.token, sell) || x.amount !== want.amount) fail("it takes a different token or amount");
    const steps = [...(read(SETTLER, "execute", x.data) || fail("unknown bridge call")).actions];
    if (!native) {
      const t = read(SETTLER, "TRANSFER_FROM", steps.shift() || "0x") || fail("unknown first step");
      if (!same(t.recipient, x.target) || !same(t.permit.permitted.token, sell) || t.permit.permitted.amount !== want.amount) fail("it moves a different token or amount");
    }
    const last = read(SETTLER, "BASIC", steps.pop() || "0x") || fail("unknown last step");
    // Fee steps: ours exactly once, and at most one small one for 0x.
    let ours = 0, theirs = 0, rest = want.amount;
    const swap = read(SETTLER, "SETTLER_SWAP", steps.at(-1) || "0x"); if (swap) steps.pop();
    for (const s of steps) {
      const f = read(SETTLER, "BASIC", s) || fail("unknown step"); if (!same(f.token, sell)) fail("a fee is in another token");
      let to = f.pool; rest -= rest * f.ppm / ALL;
      if (native) { if (f.data !== "0x" || f.offset !== 0n) fail("unknown fee step"); }
      else { const t = same(f.pool, sell) && f.offset === 36n && read(PAY, "transfer", f.data); if (!t) fail("unknown fee step"); to = t.to; }
      if (same(to, config.fee.recipient)) { ours++; if (f.ppm !== BigInt(config.bridge.fee.bps) * 100n) fail("the project fee is not the stated one"); }
      else { theirs++; if (f.ppm > ZEROX_MAX_PPM) fail("another fee is too high"); }
    }
    if (ours !== 1 || theirs > 1) fail("the fees are not the stated ones");
    // A swap on the way: all of the rest, paid out to the bridge contract, for a minimum that is not far below its worth.
    if (swap) {
      const mid = Object.values(p.here.tokens).find((t) => same(t.address, last.token)), s = read([SWAP], "execute", swap.data)?.slippage, gap = rest - swap.amount;
      if (!s || !mid || mid === p.sell || same(mid.address, config.native)) fail("unknown swap");
      if (!same(swap.token, sell) || gap > rest / 1000000n + 1n || -gap > rest / 1000000n + 1n) fail("the swap takes another token or amount");
      if (!same(s.recipient, x.target) || !same(s.buyToken, mid.address)) fail("the swap pays someone else or another token");
      const price = quote.usd && { from: quote.usd.from, to: mid.kind === "USD" ? 1 : mid.kind === p.buy.kind ? quote.usd.to : NaN };
      if (s.minAmountOut <= 0n || !(costPct(want.amount, s.minAmountOut, p.sell, mid, price) <= config.bridge.maxCostPct)) fail("the swap's minimum is too low");
    }
    const put = swap ? last.token : sell;
    // The rest goes to Relay. The deposit names the user, so it is the user's.
    if (!same(last.token, put) || last.ppm !== ALL || last.offset !== 68n || !same(last.pool, depository(config, p.here))) fail("the money goes somewhere other than the bridge");
    const d = read(DEPOSIT, native && !swap ? "depositNative" : "depositErc20", last.data) || fail("unknown bridge deposit");
    if (!same(d.depositor, want.taker)) fail("the deposit is in another name");
    if ((!native || swap) && !same(d.token, put)) fail("the deposit is in another token");
    return { settler: x.target, swapper: swap ? swap.settler : null, out, min, request: d.id, zeroEx: theirs === 1 };
  }
  // The same address is used on both networks. That is safe for an ordinary account, also one with EIP-7702 code,
  // but a contract wallet may not exist, or belong to someone else, on the other network.
  const ordinary = (code) => code === "0x" || /^0xef0100[0-9a-f]{40}$/i.test(code);

  const api = { plan, coin, depository, match, isSolana, costPct, checkRoute, ordinary, FEATURE, EXEC, SETTLER, SWAP, PAY, DEPOSIT };
  if (typeof module === "object") module.exports = api; else root.CWRoute = api;
})(globalThis);
