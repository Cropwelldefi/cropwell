// Copies the ethers library to app/, where the site build picks it up.
const fs = require("fs"), path = require("path"), app = path.join(__dirname, "../app");
fs.mkdirSync(app, { recursive: true });
fs.copyFileSync(path.join(__dirname, "../node_modules/ethers/dist/ethers.umd.min.js"), path.join(app, "ethers.js"));
