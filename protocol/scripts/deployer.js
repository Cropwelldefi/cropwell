// Testnet deployment, not part of the public site. A temporary key, used only on test networks,
// signs every step. Every signed step is saved first, so an interrupted run continues where it stopped.
(function (root) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const GAS = 62_000_000n;   // measured total for all steps, rounded up (see test/deployer.test.js)
  const ALLOWED = [46630, 84532];

  async function budget(provider, address) {
    const [balance, fee] = await Promise.all([provider.getBalance(address), provider.getFeeData()]);
    const gas = GAS * (fee.maxFeePerGas ?? fee.gasPrice ?? 0n) * 11n / 10n + 10n ** 14n;
    const left = balance > gas ? balance - gas : 0n, cap = 5n * 10n ** 16n, want = left * 9n / 10n;
    return { balance, gas, liquidity: want > cap ? cap : want, min: gas + 3n * 10n ** 15n };
  }

  // job: plain object kept by the caller; save() must persist it before returning.
  async function run({ ethers, provider, key, chainId, job, save, deployAll, artifacts, brand, onStep, lag = 2500 }) {
    if (!ALLOWED.includes(chainId)) throw new Error("Testnet only");
    const wallet = new ethers.Wallet(key, provider);
    job.txs ||= [];
    job.nonce ??= await provider.getTransactionCount(wallet.address);
    job.block ??= await provider.getBlockNumber();
    save();
    let i = 0;
    const publish = async (raw, hash) => { try { return await provider.broadcastTransaction(raw); } catch (e) { const t = await provider.getTransaction(hash).catch(() => null); if (t) return t; throw e; } };
    wallet.sendTransaction = async (req) => {
      const k = i++;
      if (!job.txs[k]) {
        let full;
        for (let tries = 0; ; tries++) {
          try { full = await wallet.populateTransaction({ ...req, nonce: job.nonce + k }); break; }
          catch (e) { if (tries >= 4 || e.code === "INSUFFICIENT_FUNDS") throw e; await sleep(lag); }   // public nodes can trail each other
        }
        delete full.from;
        const raw = await wallet.signTransaction(full);
        job.txs[k] = { raw, hash: ethers.keccak256(raw) }; save();
      }
      const { raw, hash } = job.txs[k];
      return (await provider.getTransaction(hash).catch(() => null)) || publish(raw, hash);
    };
    const call = provider.call.bind(provider);
    provider.call = async (t) => { await sleep(lag); return call(t); };   // read after the last step has spread
    try {
      const d = await deployAll({ brand, ethers, signer: wallet, artifacts, recipient: job.recipient, liquidityWeth: BigInt(job.liquidity), teamBps: 500, mcapThreshold: BigInt(job.threshold), onStep });
      return { ...d, chainId, block: job.block };
    } finally { provider.call = call; }
  }

  // Sends what is left of the test ETH to the owner's address.
  async function sweep({ ethers, provider, key, to }) {
    const w = new ethers.Wallet(key, provider), [bal, fee] = await Promise.all([provider.getBalance(w.address), provider.getFeeData()]);
    const price = fee.maxFeePerGas ?? fee.gasPrice, gas = await provider.estimateGas({ from: w.address, to, value: 1n }), keep = gas * price * 2n + 2n * 10n ** 13n;
    if (bal > keep) await (await w.sendTransaction({ to, value: bal - keep, gasLimit: gas * 6n / 5n })).wait();
  }
  const api = { run, sweep, budget, GAS };
  if (typeof module !== "undefined") module.exports = api; else root.CWDeployer = api;
})(typeof window === "undefined" ? globalThis : window);
