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
    /// Swaps an exact amount held by this contract. The zero address stands for the network's own coin.
    function go(Key calldata key, bool zeroForOne, uint256 amount) external { manager.unlock(abi.encode(key, zeroForOne, amount)); }
    function pay(address c, uint256 a) private { if (c == address(0)) manager.settle{value: a}(); else { manager.sync(c); IToken(c).transfer(address(manager), a); manager.settle(); } }
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (Key memory key, bool zeroForOne, uint256 amount) = abi.decode(data, (Key, bool, uint256));
        int256 d = manager.swap(key, Swap(zeroForOne, -int256(amount), zeroForOne ? 4295128740 : 1461446703485210103287273052203988822378723970341), "");
        int128 d0 = int128(d >> 128); int128 d1 = int128(d);
        if (d0 < 0) pay(key.currency0, uint128(-d0));
        if (d1 < 0) pay(key.currency1, uint128(-d1));
        if (d0 > 0) manager.take(key.currency0, address(this), uint128(d0));
        if (d1 > 0) manager.take(key.currency1, address(this), uint128(d1));
        return "";
    }
}
