// Reads every vault on the Earn page on mainnet and fails if they differ from what the site says. Nothing is signed or sent.
const { ethers } = require("ethers"), config = require("../site/js/mainnet-config.js"), V = require("../site/js/mainnet-vault.js"), Rates = require("../site/js/mainnet-rates.js");
const problems = [], check = async (name, f) => { try { console.log(`ok   ${name}: ${await f()}`); } catch (e) { problems.push(name); console.log(`FAIL ${name}: ${e.why || e.message.split("\n")[0]}`); } };
const GATES = ["receiveSharesGate", "sendSharesGate", "receiveAssetsGate", "sendAssetsGate"], need = (ok, why) => { if (!ok) throw new Error(why); };

(async () => {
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
    const v = config.vaults[0], r = await fetch("https://api.morpho.org/graphql", { method: "POST", headers: { "content-type": "application/json", origin: "https://example.com" }, signal: AbortSignal.timeout(20000), body: JSON.stringify({ query: `{vaultV2ByAddress(address:"${v.address}",chainId:${v.chain}){listed caps(first:100){items{allocation data{... on CollateralCapData{collateralToken{symbol name}}}}}}}` }) });
    need(r.headers.get("access-control-allow-origin"), "closed to other sites"); const x = (await r.json()).data.vaultV2ByAddress, all = x.caps.items.filter((c) => c.data?.collateralToken && Number(c.allocation)); need(x.listed && all.length, "no answer"); return all.map((c) => c.data.collateralToken.symbol).join(", ");
  });
  for (const s of config.stakes) await check(`${s.by}'s rate`, async () => { const r = await fetch(Rates.STAKING[s.id].url, { headers: { origin: "https://example.com" }, signal: AbortSignal.timeout(20000) }), y = Rates.STAKING[s.id].read(await r.json()); need(r.headers.get("access-control-allow-origin") === "*" && y > 0.005 && y < 0.2, "the answer has changed shape"); return `${(100 * Rates.aprOf(y)).toFixed(2)}% APR, ${(100 * y).toFixed(2)}% APY`; });
  if (problems.length) { console.log("\nProblems: " + problems.join("; ")); process.exit(1); }
})();
