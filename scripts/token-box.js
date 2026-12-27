// Chooses the real token's box: without an address in src/token.json the page says none is published.
// The page keeps both versions between <!--token:none--> / <!--token:live--> and <!--/token-->.
const { ethers } = require("../protocol/node_modules/ethers");
module.exports = (page, token) => {
  if (token.address) {
    if (token.chainId !== 4663) throw new Error("The real token lives on Robinhood Chain (4663)");
    if (!/^0x[0-9a-fA-F]{40}$/.test(token.address) || ethers.getAddress(token.address.toLowerCase()) !== token.address) throw new Error("src/token.json: the address is wrong or lacks its checksum capitals");
  }
  const keep = token.address ? "live" : "none", seen = new Set();
  const out = page.replace(/<!--token:(none|live)-->([\s\S]*?)<!--\/token-->/g, (_, kind, html) => { seen.add(kind); return kind === keep ? html : ""; });
  if (seen.size !== 2) throw new Error("The token box is missing from the page");
  return out.replaceAll("{tokenAddress}", token.address).replaceAll("{tokenLink}", `${token.explorer}/token/${token.address}`);
};
