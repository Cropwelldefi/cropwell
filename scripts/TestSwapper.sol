// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Used by scripts/try-launch.js on local copies of a network only. Never deployed anywhere else.
struct Key { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }
struct Swap { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }
interface IManager {
    function unlock(bytes calldata) external returns (bytes memory);
    function swap(Key memory, Swap memory, bytes calldata) external returns (int256);
    function sync(address) external;
    function settle() external payable returns (uint256);
    function take(address, address, uint256) external;
}
interface IToken { function transfer(address, uint256) external returns (bool); function balanceOf(address) external view returns (uint256); }

contract TestSwapper {
    IManager immutable manager;
    constructor(address m) { manager = IManager(m); }
    receive() external payable {}
    /// Swaps an exact amount held by this contract. currency0 is always ETH.
    function go(Key calldata key, bool buy, uint256 amount) external { manager.unlock(abi.encode(key, buy, amount)); }
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (Key memory key, bool buy, uint256 amount) = abi.decode(data, (Key, bool, uint256));
        int256 d = manager.swap(key, Swap(buy, -int256(amount), buy ? 4295128740 : 1461446703485210103287273052203988822378723970341), "");
        int128 d0 = int128(d >> 128); int128 d1 = int128(d);
        if (d0 < 0) manager.settle{value: uint128(-d0)}();
        if (d1 < 0) { manager.sync(key.currency1); IToken(key.currency1).transfer(address(manager), uint128(-d1)); manager.settle(); }
        if (d0 > 0) manager.take(address(0), address(this), uint128(d0));
        if (d1 > 0) manager.take(key.currency1, address(this), uint128(d1));
        return "";
    }
}
