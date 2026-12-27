// Reads a pasted token's name, symbol and decimals from the network, and looks it up in GoPlus' public risk scan.
// The price function answers with this under /api/swap?kind=token, because the free Netlify plan allows few rate limits. Only the network and the token's address are sent on, never anything about the visitor.
import live from "../site/js/mainnet-config.js";
import rules from "../site/js/mainnet-token.js";

const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const get = async (url, init, ms) => { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); };

// Text comes back as a string, or as 32 bytes from some old tokens.
function text(hex) {
  const b = Buffer.from(String(hex || "").replace(/^0x/, ""), "hex");
  if (b.length === 32) return b.toString("utf8").replace(/\0+$/, "");
  if (b.length < 64) return "";
  const at = Number(BigInt("0x" + b.subarray(0, 32).toString("hex"))); if (!(at + 32 <= b.length)) return "";
  const size = Number(BigInt("0x" + b.subarray(at, at + 32).toString("hex")));
  return size <= b.length - at - 32 ? b.subarray(at + 32, at + 32 + Math.min(size, 200)).toString("utf8") : "";
}

export default async (q) => {
  const id = q.get("chain"), address = (q.get("address") || "").toLowerCase(), chain = Object.hasOwn(live.chains, id) ? live.chains[id] : null;
  if (!chain || !rules.isAddress(address)) return reply(400, { error: "input" });

  const rpc = async (method, params) => { const x = await get(chain.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }, 6000); if (x.error) throw Object.assign(new Error("rpc"), { answered: true }); return x.result; };
  const call = (data) => rpc("eth_call", [{ to: address, data }, "latest"]).catch((e) => { if (e.answered) return "0x"; throw e; });
  let code, dec, symbol, name, x;
  try {
    // name(), symbol(), decimals()
    [code, name, symbol, dec, x] = await Promise.all([rpc("eth_getCode", [address, "latest"]), call("0x06fdde03"), call("0x95d89b41"), call("0x313ce567"),
      get(`https://api.gopluslabs.io/api/v1/token_security/${id}?contract_addresses=${address}`, {}, 6000).catch(() => null)]);
  } catch { return reply(502, { error: "upstream" }); }
  const decimals = /^0x[0-9a-f]{64}$/i.test(dec) ? Number(BigInt(dec)) : NaN;
  if (!code || code === "0x" || !(decimals <= 36)) return reply(200, { error: "not_token" });
  return reply(200, { address, decimals, symbol: rules.clean(text(symbol), 16), name: rules.clean(text(name), 40), scan: rules.scan(x?.result?.[address]) });
};
