// Tries the Solana launch code on a local test validator with copies of the real programs: platform, launch with a first buy, buy, sell, collecting.
// No real funds. The keys made here exist only on that local copy and are gone when it stops.
// Needs solana-test-validator (docs.anza.xyz) and @solana/web3.js@1. Usage: node scripts/try-launchlab.js
const { spawn } = require("child_process"), fs = require("fs"), os = require("os"), path = require("path"), web3 = require("@solana/web3.js"), config = require("../site/js/mainnet-config.js"), S = require("../site/js/mainnet-sol.js");
const L = { ...config.launch.sol }, MAIN = "https://api.mainnet-beta.solana.com", LOCAL = "http://127.0.0.1:8899", CPMM = "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C", META = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s", sleep = (ms) => new Promise((r) => setTimeout(r, ms)), need = (ok, why) => { if (!ok) throw new Error(why); }, sol = (x) => Number(x) / 1e9, near = (a, b) => { const d = a > b ? a - b : b - a; return d <= 2n + b / 500n; };

(async () => {
  let node, step = "reading Raydium's settings", bad, late;
  try {
    const main = new web3.Connection(MAIN, "confirmed"), p = S.places({ web3 }), at = async (k) => { for (let i = 0; ; i++) try { return await main.getAccountInfo(k); } catch (e) { if (i > 5) throw e; await sleep(3000); } };
    const real = S.readConfig(web3, (await at(p.config)).data); console.log("     LaunchLab's SOL settings: " + JSON.stringify(real, (_, v) => typeof v === "bigint" ? v.toString() : v));
    for (let i = 0; i < 8; i++) { const [k] = web3.PublicKey.findProgramAddressSync([Buffer.from("amm_config"), Buffer.from([0, i])], new web3.PublicKey(CPMM)), a = await at(k); if (a) console.log(`     pool type ${i} ${k.toBase58()}: trade fee ${Number(a.data.readBigUInt64LE(12)) / 1e4}%, of which Raydium takes ${Number(a.data.readBigUInt64LE(20) + a.data.readBigUInt64LE(28)) / 1e4}%, creator fee ${Number(a.data.readBigUInt64LE(108)) / 1e4}%`); }
    if (real.protocolRate === L.protocolRate) console.log("ok   Raydium's settings match ours"); else { late = `Raydium's part is ${real.protocolRate} millionths, the settings say ${L.protocolRate}`; L.protocolRate = real.protocolRate; }

    step = "starting the local copy"; const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sol-")), log = fs.openSync(path.join(dir, "log"), "w");
    // The public server is busy at times, so the copy gets three tries.
    const link = new web3.Connection(LOCAL, "confirmed");
    for (let go = 1, up = false; !up; go++) {
      let ended = false; node = spawn("solana-test-validator", ["--ledger", dir + "/ledger", "--url", MAIN, "--reset", "--quiet", "--clone-upgradeable-program", S.PROGRAM, "--clone-upgradeable-program", META, "--clone-upgradeable-program", CPMM, "--clone", p.config.toBase58(), "--clone", L.platform.pool], { stdio: ["ignore", log, log] }); node.on("exit", () => { ended = true; }); node.on("error", () => { ended = true; });
      for (let i = 0; i < 120 && !up && !ended; i++) { await sleep(1000); up = await link.getSlot().then((n) => n > 3, () => false); }
      if (!up) { node.kill(); console.log("     the copy did not start:\n" + fs.readFileSync(path.join(dir, "log"), "utf8").slice(-1200)); need(go < 3, "the copy did not start"); await sleep(15000); }
    }
    const make = async () => { const k = web3.Keypair.generate(), sig = await link.requestAirdrop(k.publicKey, 200e9); await link.confirmTransaction(sig, "confirmed"); return k; }, [boss, maker, other] = [await make(), await make(), await make()], id = (k) => k.publicKey.toBase58(), admin = id(boss), me = id(maker);
    const send = async (tx, ...keys) => { tx.sign(...keys); const raw = tx.serialize(), sig = await link.sendRawTransaction(raw); const r = await link.confirmTransaction({ signature: sig, blockhash: tx.recentBlockhash, lastValidBlockHeight: tx.lastValidBlockHeight }, "confirmed"); need(!r.value.err, "failed: " + JSON.stringify(r.value.err)); return raw.length; }, purse = async (k) => { const a = await link.getAccountInfo(k); return a ? a.data.readBigUInt64LE(64) : 0n; };

    step = "refusing without a platform"; const mint = web3.Keypair.generate(), order = { web3, L, link, admin, me, mint: id(mint), name: "Garden Snail Test", symbol: "SNAIL", first: 1000000000n };
    need(await S.prepare(order).then(() => "", (e) => e.why) === "no platform", "a launch without the platform was not refused");
    step = "setting up the platform"; const cost = await link.getBalance(boss.publicKey); await send(await S.pack(web3, link, admin, [S.platformCall(web3, L, admin)]), boss); console.log(`ok   the platform is set up with one signature, for ${sol(cost - await link.getBalance(boss.publicKey))} SOL`);

    step = "launching"; const ready = await S.prepare(order).catch(async (e) => {
      // Says which part Raydium refuses, by trying the launch alone with one thing changed at a time.
      const odd = { "no first buy": { first: 0n }, "no address for details": { uri: "", first: 0n }, "a short address": { uri: "https://a.io/a.json", first: 0n }, "a raise of 30 SOL": { L: { ...L, goal: 30000000000n }, first: 0n }, "80% for sale": { L: { ...L, forSale: 800000000000000n }, first: 0n } };
      for (const [name, x] of Object.entries(odd)) console.log(`     with ${name}: ` + await S.prepare({ ...order, ...x }).then(() => "accepted", (f) => f.why)); throw e;
    }), before = await link.getBalance(maker.publicKey), size = await send(ready.tx, maker, mint), q = S.places({ web3, admin, creator: me, mint: id(mint) }), held = await purse(q.purse(me, id(mint)));
    need(held === ready.got && held > 0n, `the first buy gave ${held}, the dry run said ${ready.got}`); console.log(`ok   launched ${id(mint)}, a first buy of 1 SOL gave ${Number(held) / 1e6} tokens, all for ${sol(before - await link.getBalance(maker.publicKey))} SOL, in ${size} of at most 1232 bytes`);
    const t = await S.read({ web3, link, admin, mint: id(mint), me }); need(t && t.open && t.creator === me && t.supply === L.supply && t.goal === L.goal && t.locked === 0n, "the token does not match what was chosen"); need(near(t.owed, 10000000n), "the creator is owed " + t.owed);
    need(await S.read({ web3, link, admin: me, mint: id(mint) }) === null, "a token of another platform was accepted");
    const info = await link.getParsedAccountInfo(mint.publicKey); need(info.value.data.parsed.info.mintAuthority === null && info.value.data.parsed.info.freezeAuthority === null, "someone can still make or freeze tokens"); console.log("ok   nobody can make more tokens or freeze them");

    step = "buying"; const who = id(other), r = S.places({ web3, admin, creator: me, mint: id(mint) }), vaults = async () => [await purse(r.creatorVault), await purse(r.projectVault)], v0 = await vaults(), paid = 10000000000n;
    await send(await S.pack(web3, link, who, [S.openPurse(web3, r, who, id(mint)), ...S.fill(web3, r, who, paid), S.tradeCall(web3, r, who, "buy", paid, 1n), S.closePurse(web3, r, who)]), other); const v1 = await vaults();
    need(near(v1[0] - v0[0], paid / 100n) && near(v1[1] - v0[1], paid / 100n), `wrong fees on a buy: ${v1[0] - v0[0]}, ${v1[1] - v0[1]}`); console.log(`ok   a buy of 10 SOL paid the creator ${sol(v1[0] - v0[0])} and the project ${sol(v1[1] - v0[1])} SOL`);
    step = "selling"; const all = await purse(r.purse(who, id(mint))), had = await link.getBalance(other.publicKey); await send(await S.pack(web3, link, who, [S.openPurse(web3, r, who, S.SOL), S.tradeCall(web3, r, who, "sell", all, 1n), S.closePurse(web3, r, who)]), other); const v2 = await vaults(), back = BigInt(await link.getBalance(other.publicKey) - had);
    need(back > paid * 95n / 100n && near(v2[0] - v1[0], back * 10000n / (980000n - L.protocolRate)) && near(v2[1] - v1[1], back * 10000n / (980000n - L.protocolRate)), `selling returned ${back}, fees ${v2[0] - v1[0]}, ${v2[1] - v1[1]}`); console.log(`ok   selling everything back returned ${sol(back)} SOL`);

    step = "collecting"; for (const [name, key, i] of [["creator", maker, 0], ["project", boss, 1]]) { const had = await link.getBalance(key.publicKey); await send(await S.claim({ web3, link, admin, me: id(key), who: name }), key); need((await vaults())[i] === 0n, name + ": nothing was collected"); console.log(`ok   the ${name} collected ${sol(await link.getBalance(key.publicKey) - had)} SOL`); }
    console.log("     Not tested: the move to a normal pool after 85 SOL, which Raydium's own wallet carries out.");
  } catch (e) { bad = e; }
  node?.kill(); if (late) console.log("FAIL Solana, settings: " + late); if (bad) { console.log(`FAIL Solana, ${step}: ${bad.message}${bad.why ? " " + bad.why : ""}`); if (bad.logs) console.log(bad.logs.slice(-12).join("\n")); process.exit(1); } process.exit(late ? 1 : 0);
})();
