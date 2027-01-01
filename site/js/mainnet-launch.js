// Token launches through Clanker v5, checked before anything reaches the wallet.
// Nothing here is a Cropwell contract: the user's wallet calls Clanker's factory directly.
(function (root) {
  const PARAMS = "(address creator, (address recipient, address admin, uint16 relativeWeightBps, bool isCreator)[] feeSlots, string tokenName, string tokenSymbol, string tokenContractURI, bytes32 creatorSalt, address quoteToken, uint64 expectedConfigVersion, uint64 deadline, bool metadataEditable, string[] metadataKeys, string[] metadataValues, (uint32 buyTaxRate, uint32 sellTaxRate, uint32 creatorAllocationShare, uint32 burnAllocationShare, uint32 dividendAllocationShare, uint32 integratorAllocationShare, uint256 minimumDividendHolding) taxConfiguration, address creatorFeeRecipient, address integratorFeeRecipient, bool antiSnipeEnabled)";
  const TAX = "(uint32 buyTaxRate, uint32 sellTaxRate, uint32 creatorAllocationShare, uint32 burnAllocationShare, uint32 dividendAllocationShare, uint32 integratorAllocationShare, uint256 minimumDividendHolding)";
  const RATES = "(uint256 quoteRate, uint256 burnRate, uint256 protocolRate, uint256 creatorRate, uint256 dividendRate, uint256 integratorRate, uint256 surchargeRate)";
  const BUY = "(address fundingToken, uint256 amountIn, uint256 minAmountOut, bytes routeData)", ROUTE = "(uint8 swapType, address tokenIn, address tokenOut, address poolAddress, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[]";
  const FACTORY = [
    "function hook() view returns (address)", "function tokenDeployer() view returns (address)", "function launchCreationEnabled() view returns (bool)", "function configVersion() view returns (uint64)",
    "function nativeLaunchFee() view returns (uint256)", "function launchSupply() view returns (uint256)", "function quoteConfig(address) view returns (bool registered, uint8 quoteDecimals, int24 startTick)",
    `function previewTaxConfiguration(${TAX}) view returns (uint64 configVersion, ${RATES} buyRates, ${RATES} sellRates, bool dividendsEnabled, uint256 minimumDividendHoldingRequirement)`,
    `function launchTokenInitCodeHash(${PARAMS}) view returns (bytes32)`, `function createLaunch(${PARAMS}) payable returns (address token, bytes32 poolId)`, "function isLaunchToken(address) view returns (bool)",
    `function createLaunchAndBuy(${PARAMS}, ${BUY}) payable returns (address token, bytes32 poolId, uint256 amountOut)`, "function launchBuyAdapter() view returns (address)", "function tickSpacing() view returns (int24)",
    "function creatorRights(address) view returns ((address originalCreator, address currentCreator, address pendingCreator, address creatorFeeRecipient, bytes32 poolId, bool metadataEditable))",
    "event Launched(address indexed token, bytes32 indexed poolId, address indexed originalCreator, address quoteToken, uint256 launchSupply, int24 tickSpacing)",
  ];
  const HOOK = ["function feeEscrow() view returns (address)", "function poolFeeSlots(bytes32) view returns ((address recipient, address admin, uint16 weightBps, bool isCreator)[])",
    `function poolConfig(bytes32) view returns (bool initialized, bool tokenIsCurrency0, address token, address quoteToken, address currentCreator, address creatorFeeRecipient, (uint32 protocolTaxShare, uint32 minimumProtocolFeeRate, uint32 maximumProtocolFeeRate, address protocolFeeRecipient) protocolFeeConfiguration, (uint32 startTotalFeeRate, uint32 windowSeconds) antiSnipeConfiguration, uint48 launchTime, bool antiSnipeEnabled, address integratorFeeRecipient, address dividend, ${TAX} taxConfiguration)`];
  const ESCROW = ["function owed(address recipient, address currency) view returns (uint256)", "function claimFor(address recipient, address currency)"];
  const TOKEN = ["function extraMetadata(string) view returns (string)", "function balanceOf(address) view returns (uint256)", "function name() view returns (string)", "function symbol() view returns (string)", "function totalSupply() view returns (uint256)"];
  const ZERO = "0x0000000000000000000000000000000000000000", DEAD = "0x000000000000000000000000000000000000dEaD", WHOLE = 100000000, RATE = 10n ** 24n;
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase(), refuse = (why) => { throw Object.assign(new Error(why), { code: "UNSAFE_LAUNCH", why }); };

  /* ---------- names ---------- */
  // This catches plain copies. It cannot catch every misleading name, which is why the page also warns and takes reports.
  const INSIDE = ["cropwell", "cwell", "robinhood", "clanker", "coinbase", "uniswap", "paxos", "circleusd", "tether", "usdcoin", "morpho", "steakhouse", "bitget", "metamask", "binance", "blackrock", "ethereum", "bitcoin", "microsoft", "nvidia", "tesla", "spacex", "openai", "anthropic", "elonmusk", "presale", "airdrop"];
  const WORDS = ["eth", "weth", "steth", "wsteth", "cbeth", "btc", "wbtc", "cbbtc", "usd", "dai", "bnb", "xrp", "pons", "bnkr", "official", "trump", "elon", "musk", "tsla", "aapl", "nvda", "msft", "googl", "amzn", "mstr", "pltr"];
  // Everyday words, refused only when they are the whole name or symbol.
  const ALONE = ["sol", "hood", "base", "aero", "apple", "google", "amazon", "meta", "goog", "spy", "qqq", "coin", "gme"];
  const plain = (s) => s.toLowerCase().replace(/[013457$@]/g, (c) => ({ 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", $: "s", "@": "a" })[c]).replace(/[^a-z]/g, ""), look = (s) => plain(s).replace(/l/g, "i");
  // Returns what is wrong, or null.
  function checkName(name, symbol) {
    if (!/^[A-Za-z0-9][A-Za-z0-9 .'&-]{1,31}$/.test(name) || !/[A-Za-z]/.test(name) || / $| {2}/.test(name)) return "name";
    if (!/^[A-Z0-9]{2,10}$/.test(symbol) || !/[A-Z]/.test(symbol)) return "symbol";
    const copies = (s) => INSIDE.some((w) => look(s).includes(look(w))) || look(s).includes("usd");
    const hit = (list, parts) => parts.map(look).some((p) => list.some((w) => look(w) === p));
    return copies(name) || copies(symbol) || hit(WORDS, [...name.split(/[ .'&-]+/), name, symbol]) || hit(ALONE, [name, symbol]) ? "copy" : null;
  }

  /* ---------- description, X account and picture ---------- */
  // Stored in the token itself, in the format Clanker uses, and fixed for good. Links in the text are refused, because they are how scams send people elsewhere.
  const PICTURE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]{1,8000}={0,2}$/, HANDLE = /^[A-Za-z0-9_]{1,15}$/;
  const textOk = (t) => t.length <= 280 && !/[\p{Cc}\p{Cf}]/u.test(t) && !/:\/\/|www\.|\b[a-z0-9-]+\.(com|org|net|io|xyz|me|gg|app|fun|finance|fi|co|link|site|online|info|top|vip|pro|dev|ai|eth|ly)\b/i.test(t);
  function checkAbout({ text = "", x = "", picture = "" }) { return !textOk(text) ? "text" : x && !HANDLE.test(x) ? "x" : picture && !PICTURE.test(picture) ? "picture" : null; }
  const pack = ({ text = "", x = "", picture = "" }) => [picture, JSON.stringify({ ...(text && { description: text }), ...(x && { socialMediaUrls: [{ platform: "x", url: "https://x.com/" + x }] }) })];
  // Anything that does not pass the same checks is left out, since a token can also be launched elsewhere.
  function unpack(picture, metadata) {
    let m; try { m = JSON.parse(metadata); } catch { m = null; }
    const text = typeof m?.description === "string" && textOk(m.description) ? m.description : "", url = Array.isArray(m?.socialMediaUrls) ? m.socialMediaUrls.find((u) => u?.platform === "x")?.url : "", x = /^https:\/\/x\.com\/([A-Za-z0-9_]{1,15})$/.exec(typeof url === "string" ? url : "")?.[1] || "";
    return { text, x, picture: PICTURE.test(picture) ? picture : "" };
  }

  /* ---------- launching ---------- */
  const contracts = ({ ethers, chain, runner }) => ({ factory: new ethers.Contract(chain.launch.factory, FACTORY, runner), hook: new ethers.Contract(chain.launch.hook, HOOK, runner), escrow: new ethers.Contract(chain.launch.escrow, ESCROW, runner) });
  // Turns the creator's chosen part into Clanker's two numbers. Clanker takes a tenth of the tax, but at least 0.5% of the trade, so 0.5% up to a 5% tax.
  // burn: the part that goes out of circulation in the token itself, which Clanker does on every trade.
  function terms({ projectRate, creatorRate: r, burnRates }, creator = r.min, burn = 0) {
    const taxRate = creator + projectRate + burn + 500000, rest = creator + projectRate + burn;
    if (!Number.isInteger(creator) || creator < r.min || creator > r.max || (creator - r.min) % r.step || !burnRates.includes(burn) || taxRate > 5000000) refuse("rate");
    return { taxRate, share: Math.ceil(projectRate * WHOLE / rest), burnShare: Math.floor(burn * WHOLE / rest) };
  }
  // The parts of each trade, in the contracts' own units, that the page promises.
  function split({ taxRate, share, burnShare = 0 }) {
    const tax = RATE * BigInt(taxRate) / BigInt(WHOLE), clanker = [tax / 10n, RATE / 200n].reduce((a, b) => a > b ? a : b), rest = tax - clanker, part = (x) => rest * BigInt(x) / BigInt(WHOLE), project = part(share), burn = part(burnShare);
    return { tax, clanker, project, burn, creator: rest - project - burn };
  }
  const percent = (rate) => Number((rate * 1000000n + RATE / 2n) / RATE) / 10000;
  const taxes = ({ taxRate, share, burnShare }) => ({ buyTaxRate: taxRate, sellTaxRate: taxRate, creatorAllocationShare: WHOLE - share - burnShare, burnAllocationShare: burnShare, dividendAllocationShare: 0, integratorAllocationShare: share, minimumDividendHolding: 0n });

  // Clanker only accepts token addresses that end in "cccc", so a matching number has to be searched for first.
  async function mine({ ethers, me, deployer, codeHash, start, tries = 1000000 }) {
    const scope = ethers.getBytes(ethers.AbiCoder.defaultAbiCoder().encode(["address", "bytes32"], [me, start])), pre = new Uint8Array(85);
    pre[0] = 255; pre.set(ethers.getBytes(deployer), 1); pre.set(ethers.getBytes(codeHash), 53);
    for (let i = 0; i < tries; i++) {
      if (i % 1024 === 1023) await new Promise((r) => setTimeout(r, 0));
      pre.set(ethers.getBytes(ethers.keccak256(scope)), 21);
      const h = ethers.keccak256(pre);
      if (h.endsWith("cccc")) return { salt: ethers.hexlify(scope.subarray(32)), token: ethers.getAddress("0x" + h.slice(26)) };
      for (let k = 63; k >= 32; k--) { scope[k] = (scope[k] + 1) & 255; if (scope[k]) break; }
    }
    return refuse("no address found");
  }

  // Who shares the creator's part: at most three other wallets, in whole percent. The creator keeps the rest, at least 1%. Returns what is wrong, or null.
  const MAX_OTHERS = 3;
  function checkShares({ ethers, me, others = [] }) {
    const seen = new Set([ZERO, String(me).toLowerCase()]); let sum = 0;
    if (others.length > MAX_OTHERS) return "shares";
    for (const o of others) {
      if (!ethers.isAddress(o.address)) return "wallet";
      const a = o.address.toLowerCase(); if (seen.has(a)) return "wallet"; seen.add(a);
      if (!Number.isInteger(o.pct) || o.pct < 1) return "shares"; sum += o.pct;
    }
    return sum > 99 ? "shares" : null;
  }
  // Every wallet is its own admin, so nobody else, the creator included, can later point its part somewhere else.
  const slots = ({ ethers, me, others }) => !others.length ? [] : [{ recipient: me, admin: me, relativeWeightBps: 10000 - 100 * others.reduce((s, o) => s + o.pct, 0), isCreator: true }, ...others.map((o) => { const a = ethers.getAddress(o.address); return { recipient: a, admin: a, relativeWeightBps: o.pct * 100, isCreator: false }; })];
  const SLIP = 5n;   // The first buy fails when it would give 5% less than the dry run.

  // Reads the factory, refuses it unless it matches the settings, and works out the exact launch.
  // pair: one of config.launchNet(id).pairs. first: what the creator spends on the first buy, in the network's own coin, or 0n.
  async function plan({ ethers, config, chain, runner, me, name, symbol, about = {}, creator, burn, now, pair = chain.pairs[0], others = [], calm = true, first = 0n }) {
    const wrong = checkName(name, symbol) || checkAbout(about) || checkShares({ ethers, me, others }); if (wrong) refuse(wrong);
    if (first < 0n || (first && (!pair.native || !chain.launch.adapter || first % 10n ** BigInt(18 - pair.dec)))) refuse("first");
    const { factory, hook } = contracts({ ethers, chain, runner }), L = terms(config.launch, creator, burn), tax = taxes(L), want = split(L), [picture, metadata] = pack(about);
    const [atHook, deployer, on, version, fee, supply, quote, preview, escrow, adapter, spacing] = await Promise.all([factory.hook(), factory.tokenDeployer(), factory.launchCreationEnabled(), factory.configVersion(), factory.nativeLaunchFee(), factory.launchSupply(), factory.quoteConfig(pair.address), factory.previewTaxConfiguration(tax), hook.feeEscrow(), first ? factory.launchBuyAdapter() : null, first ? factory.tickSpacing() : 0n]);
    if (!same(atHook, chain.launch.hook) || !same(deployer, chain.launch.tokenDeployer) || !same(escrow, chain.launch.escrow) || (first && !same(adapter, chain.launch.adapter))) refuse("unexpected contracts");
    if (!on) refuse("paused");
    if (!quote.registered || (!same(pair.address, ZERO) && Number(quote.quoteDecimals) !== pair.dec)) refuse("pair");
    for (const r of [preview.buyRates, preview.sellRates]) if (r.protocolRate !== want.clanker || r.creatorRate !== want.creator || r.integratorRate !== want.project || r.burnRate !== want.burn || r.dividendRate) refuse("fees changed");
    const params = { creator: ZERO, feeSlots: slots({ ethers, me, others }), tokenName: name, tokenSymbol: symbol, tokenContractURI: "", creatorSalt: ethers.hexlify(ethers.randomBytes(32)), quoteToken: pair.address, expectedConfigVersion: version, deadline: BigInt(now) + BigInt(first && chain.launch.buySeconds || 1200),
      // The name can never be changed later, so a token cannot turn into a copy of another one.
      metadataEditable: false, metadataKeys: ["image", "metadata", "context"], metadataValues: [picture, metadata, JSON.stringify({ interface: "Cropwell" })],
      taxConfiguration: tax, creatorFeeRecipient: me, integratorFeeRecipient: config.fee.recipient, antiSnipeEnabled: calm };
    const found = await mine({ ethers, me, deployer, codeHash: await factory.launchTokenInitCodeHash(params), start: params.creatorSalt });
    // The first buy goes straight through the new pool, with the network's own coin.
    const buy = first ? { fundingToken: ZERO, amountIn: first, minAmountOut: 1n, routeData: ethers.AbiCoder.defaultAbiCoder().encode([ROUTE], [[[2, pair.address, found.token, ZERO, 0, spacing, chain.launch.hook, "0x"]]]) } : null;
    return { params: { ...params, creatorSalt: found.salt }, token: found.token, fee, supply, rates: want, pair, buy, got: 0n };
  }
  // The exact call, with a dry run on the network first. The first dry run of a buy sets the least it may give (plan.buy.minAmountOut), and later ones have to respect it.
  async function prepare({ ethers, chain, runner, plan: p }) {
    const { factory } = contracts({ ethers, chain, runner }), name = p.buy ? "createLaunchAndBuy" : "createLaunch", value = p.fee + (p.buy ? p.buy.amountIn : 0n), args = () => p.buy ? [p.params, p.buy] : [p.params];
    const out = await factory[name].staticCall(...args(), { value }); if (!same(out.token, p.token)) refuse("another address");
    if (p.buy) {
      if (out.amountOut < p.buy.minAmountOut) refuse("first");
      if (p.buy.minAmountOut === 1n) { p.got = out.amountOut; p.buy.minAmountOut = out.amountOut * (100n - SLIP) / 100n; if (p.buy.minAmountOut <= 1n) refuse("first"); }
    }
    return { to: chain.launch.factory, data: factory.interface.encodeFunctionData(name, args()), value, gasLimit: await factory[name].estimateGas(...args(), { value }) * 12n / 10n };
  }

  /* ---------- a launched token ---------- */
  // burned: tokens at the address nobody has a key for, and those the escrow can only pay to that address.
  // Null when it was not launched with Cropwell's share, so this site shows no page for it. me: also what the escrow owes that account in this token's pair.
  async function read({ ethers, config, chain, runner, token, me }) {
    const { factory, hook, escrow } = contracts({ ethers, chain, runner });
    if (!await factory.isLaunchToken(token)) return null;
    const rights = await factory.creatorRights(token), c = await hook.poolConfig(rights.poolId);
    if (!c.initialized || !same(c.token, token) || !same(c.integratorFeeRecipient, config.fee.recipient)) return null;
    const t = new ethers.Contract(token, TOKEN, runner), [name, symbol, supply, owed, held, picture, metadata, list, waiting, gone] = await Promise.all([t.name(), t.symbol(), t.totalSupply(), me ? escrow.owed(me, c.quoteToken) : 0n, t.balanceOf(rights.originalCreator), t.extraMetadata("image"), t.extraMetadata("metadata"), hook.poolFeeSlots(rights.poolId), escrow.owed(DEAD, token), t.balanceOf(DEAD)]);
    const earners = list.length ? list.map((s) => ({ address: s.isCreator ? rights.creatorFeeRecipient : s.recipient, pct: Number(s.weightBps) / 100 })) : [{ address: rights.creatorFeeRecipient, pct: 100 }];
    return { name, symbol, supply, creator: rights.originalCreator, earners, pair: chain.pairs.find((p) => same(p.address, c.quoteToken)) || null, quote: c.quoteToken, owed, held, burned: waiting + gone, calm: c.antiSnipeEnabled, about: unpack(picture, metadata), rates: split({ taxRate: Number(c.taxConfiguration.buyTaxRate), share: Number(c.taxConfiguration.integratorAllocationShare), burnShare: Number(c.taxConfiguration.burnAllocationShare) }), buyPct: Number(c.taxConfiguration.buyTaxRate) / 1e6, sellPct: Number(c.taxConfiguration.sellTaxRate) / 1e6, launched: Number(c.launchTime) };
  }
  // What the escrow owes an account on one network, for each asset tokens can be paired with.
  async function owedTo({ ethers, chain, runner, me }) { const { escrow } = contracts({ ethers, chain, runner }); return Promise.all(chain.pairs.map(async (pair) => ({ pair, owed: await escrow.owed(me, pair.address) }))); }
  // Pays everything the escrow owes the connected account in one asset, for all of its tokens at once.
  async function claim({ ethers, chain, runner, me, pair = chain.pairs[0] }) {
    const { escrow } = contracts({ ethers, chain, runner }); await escrow.claimFor.staticCall(me, pair.address);
    return { to: chain.launch.escrow, data: escrow.interface.encodeFunctionData("claimFor", [me, pair.address]), value: 0n };
  }
  const api = { FACTORY, HOOK, ESCROW, TOKEN, checkName, checkAbout, pack, unpack, terms, split, percent, mine, checkShares, MAX_OTHERS, plan, prepare, read, owedTo, claim };
  if (typeof module === "object") module.exports = api; else root.CWLaunch = api;
})(globalThis);
