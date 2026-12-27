// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @notice Fixed supply of 1 billion. No mint, transfer tax, blacklist, pause or owner.
contract ProjectToken is ERC20, ERC20Permit {
    constructor(string memory name_, string memory symbol_, address to) ERC20(name_, symbol_) ERC20Permit(name_) {
        _mint(to, 1_000_000_000e18);
    }
}
