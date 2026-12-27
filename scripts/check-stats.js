// Reads the live data page's numbers and the liquidity pools' past fees from the site and makes sure every source answered. Nothing is signed or sent.
// SITE_URL: address to check. WAIT_MINUTES: how long to wait for a release that has them.
const url = (process.env.SITE_URL || "https://cropwell-defi.netlify.app").replace(/\/$/, ""), sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
(async () => {
  const until = Date.now() + Number(process.env.WAIT_MINUTES || 0) * 60000;
  for (;;) {
    let why;
    try {
      const r = await fetch(url + "/api/stats", { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error("HTTP " + r.status);
      const x = await r.json(), gone = ["swaps", "tvl", "burn"].filter((k) => x[k] == null);
      for (const id of ["8453", "4663"]) { const p = await fetch(`${url}/api/pools?chain=${id}`, { signal: AbortSignal.timeout(20000) }), n = p.ok ? Object.values((await p.json()).pools).filter((d) => d.volume != null && d.money > 0).length : 0; console.log(`     past fees on ${id}: ${n} pools`); if (!n) gone.push("past fees on " + id); }
      console.log(JSON.stringify(x, null, 1)); if (!gone.length) return console.log("ok   every source answered");
      why = "not readable: " + gone.join(", ");
    } catch (e) { why = e.message; }
    if (Date.now() > until) { console.log("FAIL " + why); process.exit(1); }
    console.log("waiting: " + why); await sleep(25);
  }
})();
