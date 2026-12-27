const path = require("path");
const names = [...require("./lib-deploy").names, "Markets", "MultiFarm", "TestToken", "PracticeAssets", "FarmFunder"];
const sourceOf = { TestToken: "Markets", PracticeAssets: "Markets" };
const uni = {
  WETH9: "@uniswap/v2-periphery/build/WETH9.json",
  UniswapV2Router02: "@uniswap/v2-periphery/build/UniswapV2Router02.json",
  UniswapV2Factory: "@uniswap/v2-core/build/UniswapV2Factory.json",
  UniswapV2Pair: "@uniswap/v2-core/build/UniswapV2Pair.json",
};
module.exports = () => Object.fromEntries(names.map((n) => {
  const j = require(uni[n] || path.join(__dirname, `../artifacts/contracts/${sourceOf[n] || n}.sol/${n}.json`));
  const code = j.bytecode.object || j.bytecode;
  return [n, { abi: j.abi, bytecode: code.startsWith("0x") ? code : "0x" + code }];
}));
