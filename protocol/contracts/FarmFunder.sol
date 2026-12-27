// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IRewardFarm {
    function rewardToken() external view returns (address);
    function fund(uint256 amount) external;
}

/// @notice Collects the token farms' share of the trading fee, in WETH, and pays it into their reward budget.
///         The WETH can only go to the farm. The farm is set once, during deployment, and nobody can change it.
contract FarmFunder {
    using SafeERC20 for IERC20;

    uint256 public constant INTERVAL = 1 days;

    IERC20 public immutable weth;
    address private immutable deployer;
    IRewardFarm public farm;
    uint256 public lastFlush;

    event FarmSet(address indexed farm);
    event Flushed(uint256 amount);

    constructor(IERC20 weth_, address deployer_) {
        weth = weth_;
        deployer = deployer_;
    }

    function setFarm(IRewardFarm farm_) external {
        require(msg.sender == deployer && address(farm) == address(0), "done");
        require(farm_.rewardToken() == address(weth), "bad farm");
        farm = farm_;
        emit FarmSet(address(farm_));
    }

    /// @notice WETH waiting to be paid in.
    function pending() public view returns (uint256) {
        return weth.balanceOf(address(this));
    }

    /// @notice True when the next trade should pay the waiting WETH in.
    function due() external view returns (bool) {
        return address(farm) != address(0) && block.timestamp >= lastFlush + INTERVAL && pending() > 0;
    }

    /// @notice Anyone may call this at any time. Trades call it at most once a day.
    function flush() external {
        require(address(farm) != address(0), "no farm");
        uint256 amount = pending();
        require(amount > 0, "nothing waiting");
        lastFlush = block.timestamp;
        weth.forceApprove(address(farm), amount);
        farm.fund(amount);
        emit Flushed(amount);
    }
}
