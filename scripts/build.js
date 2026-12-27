// Builds what the static site needs: the page from src/index.html, ethers and the release's commit.
// --run-tests also runs the contract tests and stops if one fails.
const fs = require("fs"), path = require("path");
const { execFileSync } = require("child_process");
const root = path.join(__dirname, ".."), site = path.join(root, "site"), src = path.join(root, "protocol");
const read = (f) => fs.readFileSync(f, "utf8");

// 1. ethers comes unchanged from the protocol project. The tests need its compiled contracts; the site does not.
for (const dir of ["vendor", "data"]) fs.mkdirSync(path.join(site, dir), { recursive: true });
fs.copyFileSync(path.join(src, "app/ethers.js"), path.join(site, "vendor/ethers.js"));
execFileSync("npx", ["hardhat", process.argv.includes("--run-tests") ? "test" : "compile"], { cwd: src, stdio: ["ignore", "inherit", "inherit"] });

// 2. The page itself: {name} placeholders become the settings the swap page uses.
const live = require(path.join(site, "js/mainnet-config.js"));
// The planned holder rates as bars: what a $1,000 swap pays.
const bar = (en, zh, bps) => `<li><span data-zh="${zh}">${en}</span><i style="width:${bps / live.fee.bps * 100}%"></i><b>$${(bps / 10).toFixed(2)}</b><em>${bps / 100}%</em></li>`;
const words = { liveFeePct: live.fee.bps / 100, bridgeFeePct: live.bridge.fee.bps / 100, bridgeEvmCount: Object.values(live.bridge.nets).filter((n) => !n.solana).length, lpFeePct: live.lpFeeBps / 100,
  holderBars: bar("No CWELL", "未持有 CWELL", live.fee.bps) + live.holderTiers.toReversed().map(([min, bps]) => { const n = min.toLocaleString("en-US"); return bar(`${n} CWELL`, `${n} CWELL`, bps); }).join("") };
const page = require("./token-box.js")(read(path.join(root, "src/index.html")), JSON.parse(read(path.join(root, "src/token.json")))).replace(/\{(\w+)\}/g, (m, k) => { if (words[k] == null) throw new Error("Unknown fact " + m); return words[k]; });
fs.writeFileSync(path.join(site, "index.html"), page);
// 3. Which commit this build comes from, so the live check can tell whether the latest release is online.
const commit = process.env.COMMIT_REF || process.env.GITHUB_SHA || execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
fs.writeFileSync(path.join(site, "data/version.json"), JSON.stringify({ commit }) + "\n");
console.log("site/ ready", words);
