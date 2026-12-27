const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path"), box = require("../scripts/token-box.js");
const page = fs.readFileSync(path.join(__dirname, "../src/index.html"), "utf8"), T = { chainId: 4663, explorer: "https://explorer.example" };
const A = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";   // example address from EIP-55
test("without an address the page says none is published", () => {
  const h = box(page, { ...T, address: "" });
  assert.match(h, /Official address: none published yet/); assert.doesNotMatch(h, /<!--token|tokenAddress|explorer\.example/);
});
test("with an address the page shows it with its link, and drops the empty version", () => {
  const h = box(page, { ...T, address: A });
  assert.ok(h.includes(`href="https://explorer.example/token/${A}"`)); assert.doesNotMatch(h, /none published yet|tokenAddress/);
});
test("a mistyped address or another chain stops the build", () => {
  for (const address of [A.toLowerCase(), A.replace("5a", "5b"), A.slice(0, -1)]) assert.throws(() => box(page, { ...T, address }));
  assert.throws(() => box(page, { ...T, address: A, chainId: 1 }));
});
