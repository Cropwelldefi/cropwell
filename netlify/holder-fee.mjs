// The swap fee for one wallet, in hundredths of a percent. CWELL holders pay less; the tiers are in mainnet-config.js.
// While CWELL has no address, or when the balance cannot be read, everyone pays the normal fee.
import live from "../site/js/mainnet-config.js";
import token from "../src/token.json" with { type: "json" };

export async function feeFor(wallet) {
  if (!token.address || !wallet) return live.fee.bps;
  try {
    // balanceOf(wallet), read on CWELL's own network whichever network the swap is on.
    const call = { to: token.address, data: "0x70a08231" + wallet.slice(2).toLowerCase().padStart(64, "0") };
    const r = await fetch(live.chains[token.chainId].rpc, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(2500),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [call, "latest"] }) });
    const { result } = await r.json();
    if (!/^0x[0-9a-fA-F]{64}$/.test(result)) throw new Error("no balance");
    const held = BigInt(result), tier = live.holderTiers.find(([min]) => held >= BigInt(min) * 10n ** 18n);
    return tier ? Math.min(live.fee.bps, tier[1]) : live.fee.bps;
  } catch (e) { console.error("holder fee", String(e?.message).slice(0, 60)); return live.fee.bps; }
}
