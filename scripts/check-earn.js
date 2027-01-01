// Reads every vault on the Earn page on mainnet and fails if they differ from what the site says. Nothing is signed or sent.
const { ethers } = require("ethers"), config = require("../site/js/mainnet-config.js"), V = require("../site/js/mainnet-vault.js"), Rates = require("../site/js/mainnet-rates.js");
const problems = [], check = async (name, f) => { try { console.log(`ok   ${name}: ${await f()}`); } catch (e) { problems.push(name); console.log(`FAIL ${name}: ${e.why || e.message.split("\n")[0]}`); } };
const GATES = ["receiveSharesGate", "sendSharesGate", "receiveAssetsGate", "sendAssetsGate"], need = (ok, why) => { if (!ok) throw new Error(why); };

(async () => {
  // Does the page's reading of each vault's limits agree with a simulated deposit of one unit? Morpho's own contract, which holds the most of each token, plays the depositor.
  const HOLDER = { 8453: "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb", 4663: "0x9D53d5E3bd5E8d4Cbfa6DB1ca238AEA02E651010" }, call = new ethers.Interface(["function approve(address,uint256)", "function deposit(uint256,address)"]);
  for (const id of Object.keys(config.chains)) await check(`room for deposits on ${config.chains[id].name}`, async () => {
    const chain = config.chains[id], list = config.vaults.filter((v) => v.chain === id), runner = new ethers.JsonRpcProvider(chain.rpc, Number(id), { staticNetwork: true, batchMaxCount: 1 }), rooms = await V.rooms({ ethers, runner, vaults: list }), wrong = [];
    for (const [n, v] of list.entries()) {
      const t = chain.tokens[v.asset], one = 10n ** BigInt(t.dec) / (t.dec === 6 ? 1n : 10000n), from = HOLDER[id], calls = [[t.address, "approve", [v.address, one]], [v.address, "deposit", [one, from]]].map(([to, f, a]) => ({ from, to, data: call.encodeFunctionData(f, a) }));
      const [block] = await runner.send("eth_simulateV1", [{ blockStateCalls: [{ stateOverrides: { [from]: { balance: "0xde0b6b3a7640000" } }, calls }] }, "latest"]), takes = block.calls[1].status === "0x1";
      if (takes !== (rooms[n] == null || rooms[n] >= one)) wrong.push(`${v.name}: the page says ${rooms[n]}, a deposit ${takes ? "works" : "fails"}`);
    }
    need(!wrong.length, wrong.join("; ")); return list.map((v, n) => `${v.name} ${rooms[n] == null ? "no limit" : rooms[n] ? ethers.formatUnits(rooms[n], chain.tokens[v.asset].dec) + " " + v.asset : "TAKES NO DEPOSITS NOW, and the page says so"}`).join("; ");
  });
  for (const v of config.vaults) {
    const id = v.chain, chain = config.withVault(v), dec = chain.tokens[v.asset].dec, runner = new ethers.JsonRpcProvider(chain.rpc, Number(id), { staticNetwork: true, batchMaxCount: 1 });
    await check(`${v.name} on ${chain.name}`, async () => {
      const x = await V.read({ ethers, chain, runner, me: ethers.ZeroAddress }), c = new ethers.Contract(v.address, ["function name() view returns (string)", ...GATES.map((g) => `function ${g}() view returns (address)`), "function timelock(bytes4) view returns (uint256)"], runner);
      need(await c.name() === v.name, "another name on-chain");
      for (const g of GATES) need(await c[g]() === ethers.ZeroAddress, `${g} is set, so some users may be blocked`);
      for (const f of ["addAdapter(address)", "increaseAbsoluteCap(bytes,uint256)"]) need(await c.timelock(ethers.id(f).slice(0, 10)) >= 259200n, `${f} needs less than 3 days' notice`);
      const plan = await V.planDeposit({ ethers, chain, runner, me: ethers.ZeroAddress, amount: 10n ** BigInt(dec) });
      return `made by Morpho's factory; holds ${v.asset}; fees ${x.perfPct.toFixed(2)}% of earnings and ${x.yearlyPct.toFixed(2)}% a year; 1 in is worth ${ethers.formatUnits(plan.back, dec)}`;
    });
    await check(`Morpho's figures for ${v.name}`, async () => {
      const get = async (p) => { const r = await fetch(`https://api.morpho.org/v1/vaults-v2/${id}:${v.address}/${p}`, { headers: { origin: "https://example.com" }, signal: AbortSignal.timeout(20000) }); need(r.ok, "HTTP " + r.status); need(r.headers.get("access-control-allow-origin") === "*", "closed to other sites"); return (await r.json()).data; };
      const s = await get("state"), y = await get("apy-averages?lookback=seven_days");
      need(BigInt(s.total_assets) > 0n && BigInt(s.withdrawable_assets) >= 0n && Number.isFinite(y.apy), "the answer has changed shape");
      return `${ethers.formatUnits(s.total_assets, dec)} in the vault, ${ethers.formatUnits(s.withdrawable_assets, dec)} free, ${(y.apy * 100).toFixed(2)}% over the past week as a yearly rate`;
    });
  }
  // The assets behind the loans come from Morpho's other service, and the staking rates from each staking firm. The page asks both from the visitor's browser.
  await check("what backs the loans", async () => {
    const out = [];
    for (const v of config.vaults) {
      const r = await fetch(`https://api.morpho.org/v0/vaults-v2/${v.chain}:${v.address}/allocations`, { headers: { origin: "https://example.com" }, signal: AbortSignal.timeout(20000) }); need(r.ok, `${v.name}: HTTP ${r.status}`); need(r.headers.get("access-control-allow-origin") === "*", "closed to other sites");
      const found = Rates.collateral({ ethers, answer: await r.json() }), names = await V.many({ ethers, runner: new ethers.JsonRpcProvider(config.chains[v.chain].rpc, Number(v.chain), { staticNetwork: true }), calls: found.map(([a]) => [a, "function name() view returns (string)"]) });
      need(names.every(Boolean), `${v.name}: a token without a name`); out.push(`${v.name}: ${names.join(", ") || "no loans listed"}`);
    }
    need(!out[0].endsWith("no loans listed"), "the answer has changed shape"); return out.join("; ");
  });
  for (const s of config.stakes) await check(`${s.by}'s rate`, async () => { const r = await fetch(Rates.STAKING[s.id].url, { headers: { origin: "https://example.com" }, signal: AbortSignal.timeout(20000) }), y = Rates.STAKING[s.id].read(await r.json()); need(r.headers.get("access-control-allow-origin") === "*" && y > 0.005 && y < 0.2, "the answer has changed shape"); return `${(100 * Rates.aprOf(y)).toFixed(2)}% APR, ${(100 * y).toFixed(2)}% APY`; });
  if (problems.length) { console.log("\nProblems: " + problems.join("; ")); process.exit(1); }
})();
