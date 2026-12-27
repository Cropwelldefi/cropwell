// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev For tests only. feeBps > 0 imitates a token that takes a tax on transfers.
contract TestERC20 is ERC20 {
    uint8 private immutable dec;
    uint256 private immutable feeBps;

    constructor(string memory s, uint8 d, uint256 f) ERC20(s, s) {
        dec = d;
        feeBps = f;
    }

    function decimals() public view override returns (uint8) {
        return dec;
    }

    function mint(address to, uint256 a) external {
        _mint(to, a);
    }

    function _update(address from, address to, uint256 a) internal override {
        uint256 fee = from == address(0) || to == address(0) ? 0 : a * feeBps / 10_000;
        if (fee > 0) super._update(from, address(0), fee);
        super._update(from, to, a - fee);
    }
}

/// @dev For tests only: tries to re-enter while receiving ETH from withdrawETH.
contract ReentrantStaker {
    address private immutable farm;
    bool public reentered;

    constructor(address f) {
        farm = f;
    }

    function run() external payable {
        (bool ok,) = farm.call{value: msg.value}(abi.encodeWithSignature("depositETH()"));
        require(ok);
        (ok,) = farm.call(abi.encodeWithSignature("withdrawETH(uint256)", msg.value / 2));
        require(ok);
    }

    receive() external payable {
        (reentered,) = farm.call(abi.encodeWithSignature("withdrawETH(uint256)", msg.value));
    }
}
