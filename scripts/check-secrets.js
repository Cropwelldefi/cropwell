// Fails if a tracked file looks like it holds a private key, a seed phrase or an .env file.
const { execFileSync } = require("child_process"), fs = require("fs");
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
const rules = [
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["64-digit hex value", /(?<![0-9a-fA-F])(?:0x)?[0-9a-fA-F]{64}(?![0-9a-fA-F])/],
  ["assigned key or seed phrase", /(?:private_?key|mnemonic|seed_?phrase|keeper_key|api_?key|secret)["']?\s*[:=]\s*["'`][^"'`]{12,}/i],
];
const bad = [];
for (const f of files) {
  if (/(^|\/)\.env(\.|$)|\.(pem|key|p12|keystore)$/i.test(f)) bad.push(`${f}: file type must not be committed`);
  if (/(^|\/)package-lock\.json$|\.(png|jpg|ico|woff2?)$/.test(f) || !fs.existsSync(f)) continue;
  fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => { for (const [name, re] of rules) if (re.test(line)) bad.push(`${f}:${i + 1}: ${name}`); });
}
if (bad.length) { console.error("Possible secrets found:\n" + bad.join("\n")); process.exit(1); }
console.log(`${files.length} files checked, no secrets found.`);
