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
const settings = path.join(site, "js/mainnet-config.js");
// Netlify's preview of a pull request can launch tokens while that is off on the real site, but only from the owner's fee wallet.
if (process.env.CONTEXT === "deploy-preview") fs.writeFileSync(settings, read(settings).replace(/send: false, (open: \[[^\]]*\]), report: ""/, 'send: true, $1, report: "preview@example.com", preview: true'));
const live = require(settings);
// The planned holder rates as bars: what a $1,000 swap pays.
const bar = (en, zh, bps) => `<li><span data-zh="${zh}">${en}</span><i style="width:${bps / live.fee.bps * 100}%"></i><b>$${(bps / 10).toFixed(2)}</b><em>${bps / 100}%</em></li>`;
const words = { liveFeePct: live.fee.bps / 100, bridgeFeePct: live.bridge.fee.bps / 100, bridgeEvmCount: Object.values(live.bridge.nets).filter((n) => !n.solana).length, lpFeePct: live.lpFeeBps / 100, launchPct: live.launch.projectRate / 1e6, launchMin: live.launch.creatorRate.min / 1e6, launchMax: live.launch.creatorRate.max / 1e6, launchNote: live.launch.send ? "" : " Launches are not open yet: you can fill in the form, but it sends nothing.", launchNoteZh: live.launch.send ? "" : "发行尚未开放：你可以填写表单，但不会发送任何内容。",
  perpFeePct: live.perps.feeTenthBps / 1000,
  futuresNote: live.perps.open ? "" : `<p><b data-zh="交易尚未开放，目前仅显示实时价格和图表。">Trading is not open yet. For now the page shows live prices and charts.</b></p>`, futuresButton: live.perps.open ? "Open futures" : "See live prices", futuresButtonZh: live.perps.open ? "打开永续合约" : "查看实时价格",
  futuresStep: live.perps.open ? `<li class="y"><b data-zh="永续合约已开放">Futures are open</b><span data-zh="委托在 Hyperliquid 上执行">Orders run on Hyperliquid</span></li>` : `<li><b data-zh="永续合约：仅供查看">Futures: view only</b><span data-zh="Hyperliquid 的实时价格和图表。交易尚未开放">Live prices and charts from Hyperliquid. Trading is not open yet</span></li>`,
  holderBars: bar("No CWELL", "未持有 CWELL", live.fee.bps) + live.holderTiers.toReversed().map(([min, bps]) => { const n = min.toLocaleString("en-US"); return bar(`${n} CWELL`, `${n} CWELL`, bps); }).join("") };
// Links and texts about launching tokens are kept as comments, and appear only when the form is shown. Those marked "on" or "off" follow launch.send.
const launching = (html) => html.replace(/<!--launch(-on|-off)? ([\s\S]*?) launch-->/g, (_, when, x) => live.launch.open.length && (!when || when === (live.launch.send ? "-on" : "-off")) ? x : "");
const page = require("./token-box.js")(launching(read(path.join(root, "src/index.html"))), JSON.parse(read(path.join(root, "src/token.json")))).replace(/\{(\w+)\}/g, (m, k) => { if (words[k] == null) throw new Error("Unknown fact " + m); return words[k]; });
fs.writeFileSync(path.join(site, "index.html"), page);
// 3. Which commit this build comes from, so the live check can tell whether the latest release is online.
const commit = process.env.COMMIT_REF || process.env.GITHUB_SHA || execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
fs.writeFileSync(path.join(site, "data/version.json"), JSON.stringify({ commit }) + "\n");
console.log("site/ ready", words);
