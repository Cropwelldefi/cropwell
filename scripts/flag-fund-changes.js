// Marks a pull request that touches contracts, addresses, fees, transaction building or the token list.
// Those changes need the project owner's approval before release. This warns; it does not block.
const { execFileSync } = require("child_process"), fs = require("fs");
const paths = [/^protocol\/contracts\/(?!test\/)/, /^protocol\/scripts\/(lib-|deployer|artifacts)/, /^site\/js\/(mainnet.*)\.js$/, /^netlify\//, /^site\/(_redirects|swap\/)/, /^src\/token\.json$/, /^(protocol\/)?package(-lock)?\.json$/];
const changed = execFileSync("git", ["diff", "--name-only", `${process.argv[2]}...HEAD`], { encoding: "utf8" }).split("\n").filter(Boolean);
const hits = changed.filter((f) => paths.some((p) => p.test(f)));
const text = hits.length ? `Owner approval needed before release. Files that can affect user funds:\n${hits.map((f) => "- " + f).join("\n")}` : "No files that can affect user funds were changed.";
console.log(text);
if (hits.length) console.log(`::warning title=Owner approval needed::${hits.length} file(s) can affect user funds. See the job summary.`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
