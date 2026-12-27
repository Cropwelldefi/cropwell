// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IUniswapV2Factory {
    function getPair(address a, address b) external view returns (address);
    function createPair(address a, address b) external returns (address);
    function setFeeTo(address to) external;
    function setFeeToSetter(address to) external;
}

interface IUniswapV2Pair {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function getReserves() external view returns (uint112, uint112, uint32);
    function price0CumulativeLast() external view returns (uint256);
    function price1CumulativeLast() external view returns (uint256);
    function totalSupply() external view returns (uint256);
    function balanceOf(address) external view returns (uint256);
    function burn(address to) external returns (uint256, uint256);
}

interface IUniswapV2Router {
    function addLiquidity(
        address a, address b, uint256 aDesired, uint256 bDesired,
        uint256 aMin, uint256 bMin, address to, uint256 deadline
    ) external returns (uint256, uint256, uint256);
    function swapExactTokensForTokens(
        uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline
    ) external returns (uint256[] memory);
}
