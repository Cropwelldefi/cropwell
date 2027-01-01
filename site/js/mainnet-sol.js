// Token launches on Solana through Raydium LaunchLab, checked before anything reaches the wallet.
// Nothing here is a Cropwell program: the user's wallet calls Raydium's program directly.
// This file makes no keys. The new token's address comes in as `mint`, and whoever made it has to sign for it.
(function (root) {
  const PROGRAM = "LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj", SOL = "So11111111111111111111111111111111111111112", TOKENS = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", META = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s", RENT = "SysvarRent111111111111111111111111111111111", SYSTEM = "11111111111111111111111111111111", BUDGET = "ComputeBudget111111111111111111111111111111";
  const OPS = { launch: [67, 153, 175, 39, 218, 16, 38, 32], buy: [250, 234, 13, 123, 213, 156, 19, 236], sell: [149, 39, 222, 155, 211, 124, 152, 26], platform: [176, 90, 196, 175, 253, 113, 220, 20], projectFee: [117, 241, 198, 168, 248, 218, 80, 29], creatorFee: [26, 97, 138, 203, 132, 171, 141, 252] };
  const RATE = 1000000n, SLIP = 5n, refuse = (why) => { throw Object.assign(new Error(why), { code: "UNSAFE_LAUNCH", why }); };

  /* ---------- bytes ---------- */
  const text = new TextEncoder(), plain = (s) => [...text.encode(s)];
  const u = (n, x) => { const out = []; for (let v = BigInt(x), i = 0; i < n; i++, v >>= 8n) out.push(Number(v & 255n)); return out; }, u8 = (x) => u(1, x), u64 = (x) => u(8, x), str = (s) => { const b = plain(s); return [...u(4, b.length), ...b]; };
  // Reads fields one after the other from an account.
  function reader(web3, data) {
    let at = 0; const take = (n) => { if (at + n > data.length) refuse("short account"); at += n; return data.subarray(at - n, at); };
    const num = (n) => take(n).reduceRight((a, b) => (a << 8n) | BigInt(b), 0n);
    return { u8: () => Number(num(1)), u16: () => Number(num(2)), u64: () => num(8), key: () => new web3.PublicKey(take(32)).toBase58(), text: (n) => new TextDecoder().decode(take(n)).replace(/\0+$/, ""), skip: (n) => { take(n); } };
  }

  /* ---------- accounts ---------- */
  function readConfig(web3, data) {
    const r = reader(web3, data); r.skip(16); const c = { curve: r.u8(), index: r.u16(), migrateFee: r.u64(), protocolRate: r.u64() };
    r.skip(8); c.minSupply = r.u64(); r.skip(8); c.minSell = r.u64(); c.minMigrate = r.u64(); c.minRaise = r.u64(); c.quote = r.key(); return c;
  }
  function readPlatform(web3, data) {
    const r = reader(web3, data); r.skip(16); const p = { feeWallet: r.key(), nftWallet: r.key(), platformScale: r.u64(), creatorScale: r.u64(), burnScale: r.u64(), projectRate: r.u64(), name: r.text(64), web: r.text(256), img: r.text(256), pool: r.key(), creatorRate: r.u64(), transferFeeAuth: r.key(), vestingWallet: r.key(), vestingScale: r.u64(), poolCreator: r.key() };
    p.restrictConfig = r.u8(); p.restrictCurve = r.u8(); return p;
  }
  function readPool(web3, data) {
    const r = reader(web3, data); r.skip(17); const p = { status: r.u8(), dec: r.u8(), quoteDec: r.u8(), migrateType: r.u8(), supply: r.u64(), forSale: r.u64(), virtualA: r.u64(), virtualB: r.u64(), sold: r.u64(), raised: r.u64(), goal: r.u64() };
    r.skip(24); p.locked = r.u64(); r.skip(32); p.config = r.key(); p.platform = r.key(); p.mint = r.key(); p.quote = r.key(); p.vaultA = r.key(); p.vaultB = r.key(); p.creator = r.key(); return p;
  }

  /* ---------- addresses ---------- */
  function places({ web3, admin, creator, mint, index = 0 }) {
    const K = (x) => new web3.PublicKey(x), program = K(PROGRAM), find = (seeds, p = program) => web3.PublicKey.findProgramAddressSync(seeds.map((s) => typeof s === "string" ? text.encode(s) : s.toBytes ? s.toBytes() : Uint8Array.from(s)), p)[0], quote = K(SOL), out = {
      program, quote, auth: find(["vault_auth_seed"]), config: find(["global_config", quote, [0], [index >> 8, index & 255]]), event: find(["__event_authority"]), projectVaultAuth: find(["platform_fee_vault_auth_seed"]), creatorVaultAuth: find(["creator_fee_vault_auth_seed"]) };
    const purse = (owner, m) => find([K(owner), K(TOKENS), K(m)], K(ATA)); out.purse = purse;
    if (admin) { out.platform = find(["platform_config", K(admin)]); out.projectVault = find(["platform_fee_vault_seed", out.platform, quote]); }
    if (creator) out.creatorVault = find(["creator_fee_vault_seed", K(creator), quote]);
    if (mint) { out.mint = K(mint); out.pool = find(["pool", out.mint, quote]); out.vaultA = find(["pool_vault", out.pool, out.mint]); out.vaultB = find(["pool_vault", out.pool, quote]); out.metadata = find(["metadata", K(META), out.mint], K(META)); }
    return out;
  }

  /* ---------- instructions ---------- */
  // "w": the account is changed, "s": it signs.
  const call = (web3, program, accounts, data) => new web3.TransactionInstruction({ programId: new web3.PublicKey(program), keys: accounts.map(([k, how = ""]) => ({ pubkey: new web3.PublicKey(k), isSigner: how.includes("s"), isWritable: how.includes("w") })), data: root.Buffer ? root.Buffer.from(data) : Uint8Array.from(data) });
  const limit = (web3, units) => call(web3, BUDGET, [], [2, ...u(4, units)]);
  const openPurse = (web3, p, owner, mint) => call(web3, ATA, [[owner, "sw"], [p.purse(owner, mint), "w"], [owner], [mint], [SYSTEM], [TOKENS]], [1]);
  const closePurse = (web3, p, owner) => call(web3, TOKENS, [[p.purse(owner, SOL), "w"], [owner, "w"], [owner, "s"]], [9]);
  const fill = (web3, p, owner, lamports) => [openPurse(web3, p, owner, SOL), call(web3, SYSTEM, [[owner, "sw"], [p.purse(owner, SOL), "w"]], [...u(4, 2), ...u64(lamports)]), call(web3, TOKENS, [[p.purse(owner, SOL), "w"]], [17])];
  const launchCall = (web3, p, L, { me, name, symbol, uri }) => call(web3, PROGRAM, [[me, "sw"], [me], [p.config], [p.platform], [p.auth], [p.pool, "w"], [p.mint, "sw"], [p.quote], [p.vaultA, "w"], [p.vaultB, "w"], [p.metadata, "w"], [TOKENS], [TOKENS], [META], [SYSTEM], [RENT], [p.event], [PROGRAM]],
    // Constant product curve (0), moves to a CPMM pool (1), nothing locked for anyone, and creator fees in SOL only (0).
    [...OPS.launch, 6, ...str(name), ...str(symbol), ...str(uri), 0, ...u64(L.supply), ...u64(L.forSale), ...u64(L.goal), 1, ...u64(0), ...u64(0), ...u64(0), 0]);
  const tradeCall = (web3, p, me, op, amount, least) => call(web3, PROGRAM, [[me, "sw"], [p.auth], [p.config], [p.platform], [p.pool, "w"], [p.purse(me, p.mint), "w"], [p.purse(me, SOL), "w"], [p.vaultA, "w"], [p.vaultB, "w"], [p.mint], [p.quote], [TOKENS], [TOKENS], [p.event], [PROGRAM], [SYSTEM], [p.projectVault, "w"], [p.creatorVault, "w"]], [...OPS[op], ...u64(amount), ...u64(least), ...u64(0)]);
  // Signed once by the project's own Solana wallet. All liquidity is locked for good: nothing is burned, so its trading fees go to that wallet.
  function platformCall(web3, L, admin) {
    const p = places({ web3, admin }), who = L.platform;
    return call(web3, PROGRAM, [[admin, "sw"], [admin], [admin], [p.platform, "w"], [who.pool], [SYSTEM], [admin], [admin]], [...OPS.platform, ...u64(RATE), ...u64(0), ...u64(0), ...u64(L.projectRate), ...str(who.name), ...str(who.web), ...str(""), ...u64(L.creatorRate), ...u64(0)]);
  }
  const claimCall = (web3, p, me, who) => call(web3, PROGRAM, who === "project" ? [[me, "sw"], [p.projectVaultAuth], [p.platform], [p.projectVault, "w"], [p.purse(me, SOL), "w"], [p.quote], [TOKENS], [SYSTEM], [ATA]] : [[me, "sw"], [p.creatorVaultAuth], [p.creatorVault, "w"], [p.purse(me, SOL), "w"], [p.quote], [TOKENS], [SYSTEM], [ATA]], OPS[who + "Fee"]);
  async function pack(web3, link, me, calls) { const { blockhash, lastValidBlockHeight } = await link.getLatestBlockhash(); const tx = new web3.Transaction({ feePayer: new web3.PublicKey(me), blockhash, lastValidBlockHeight }); tx.add(...calls); return tx; }

  /* ---------- launching ---------- */
  // Where wallets look up the token's details. Raydium refuses an empty address, and wallets read at most 200 characters.
  const about = (L, name, symbol) => { const url = L.platform.web + "/api/coin?" + new URLSearchParams({ n: name, s: symbol }); if (url.length > 200) refuse("name"); return url; };
  // Reads Raydium's settings and the project's platform, and refuses them unless they match ours.
  async function check({ web3, L, link, admin }) {
    const p = places({ web3, admin }), [config, platform] = await link.getMultipleAccountsInfo([p.config, p.platform]);
    if (!config || config.owner.toBase58() !== PROGRAM) refuse("unexpected contracts"); if (!platform || platform.owner.toBase58() !== PROGRAM) refuse("no platform");
    const c = readConfig(web3, config.data), f = readPlatform(web3, platform.data);
    if (c.curve !== 0 || c.quote !== SOL || L.supply < c.minSupply * 1000000n || L.forSale * RATE < L.supply * c.minSell || (L.supply - L.forSale) * RATE < L.supply * c.minMigrate || L.goal < c.minRaise) refuse("terms");
    if (c.protocolRate !== L.protocolRate || f.projectRate !== L.projectRate || f.creatorRate !== L.creatorRate) refuse("fees changed");
    if (f.feeWallet !== admin || f.nftWallet !== admin || f.burnScale + f.platformScale + f.creatorScale !== RATE || f.vestingScale !== 0n || f.pool !== L.platform.pool || f.restrictConfig || f.restrictCurve) refuse("platform changed");
    return { config: c, platform: f };
  }
  // The exact transaction, after a dry run on the network. The first dry run of a buy sets the least it may give, and later ones have to respect it.
  async function prepare({ web3, L, link, admin, me, mint, name, symbol, first = 0n, least = 0n, uri = about(L, name, symbol) }) {
    await check({ web3, L, link, admin }); if (first < 0n || first >= L.goal) refuse("first");
    const p = places({ web3, admin, creator: me, mint }), build = (min) => pack(web3, link, me, [limit(web3, 600000), launchCall(web3, p, L, { me, name, symbol, uri }), ...(first ? [openPurse(web3, p, me, p.mint), ...fill(web3, p, me, first), tradeCall(web3, p, me, "buy", first, min), closePurse(web3, p, me)] : [])]);
    let tx = await build(least || 1n); const { value } = await link.simulateTransaction(tx, undefined, first ? [p.purse(me, p.mint)] : [p.pool]);
    if (value.err) throw Object.assign(new Error("dry run failed"), { code: "DRY_RUN", logs: value.logs, why: JSON.stringify(value.err) });
    let got = 0n; if (first) { const data = Uint8Array.from(atob(value.accounts[0].data[0]), (c) => c.charCodeAt(0)); const r = reader(web3, data); r.skip(64); got = r.u64(); if (!got) refuse("first"); if (!least) { least = got * (100n - SLIP) / 100n; tx = await build(least); } }
    return { tx, got, least, pool: p.pool.toBase58() };
  }

  /* ---------- a launched token ---------- */
  // Null when it was not launched on the project's platform.
  async function read({ web3, link, admin, mint, me }) {
    const p = places({ web3, admin, creator: me, mint }), vaults = me ? [p.creatorVault] : [], [pool, platform, vault] = await link.getMultipleAccountsInfo([p.pool, p.platform, ...vaults]);
    if (!pool || pool.owner.toBase58() !== PROGRAM || !platform) return null;
    const t = readPool(web3, pool.data), f = readPlatform(web3, platform.data); if (t.platform !== p.platform.toBase58() || t.mint !== p.mint.toBase58()) return null;
    let owed = 0n; if (vault) { const r = reader(web3, vault.data); r.skip(64); owed = r.u64(); }
    return { ...t, projectRate: f.projectRate, creatorRate: f.creatorRate, owed, open: t.status === 0 };
  }
  // Collects the creator's fees, or the project's, as SOL in the wallet itself.
  async function claim({ web3, link, admin, me, who = "creator" }) { const p = places({ web3, admin, creator: me }); return pack(web3, link, me, [openPurse(web3, p, me, SOL), claimCall(web3, p, me, who), closePurse(web3, p, me)]); }

  const api = { PROGRAM, SOL, OPS, places, readConfig, readPlatform, readPool, platformCall, launchCall, tradeCall, openPurse, closePurse, fill, limit, pack, about, check, prepare, read, claim };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.CWSol = api;
})(typeof globalThis === "undefined" ? this : globalThis);
