// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IUniswapV2Pair} from "./interfaces/IUniswapV2.sol";
import {RewardPool} from "./RewardPool.sol";

/// @notice Receives the protocol fee (0.05% of volume, as LP tokens) and splits it automatically:
///         40% LP farm, 30% project token staking, 30% project recipient. The split cannot be changed.
///         Paid out as it is (WETH and project token), without a swap.
contract FeeCollector {
    using SafeERC20 for IERC20;

    uint256 public constant FARM_BPS = 4_000;
    uint256 public constant STAKE_BPS = 3_000;
    /// @notice Shortest wait between runs, so small calls cannot keep stretching the 7-day stream.
    uint256 public constant INTERVAL = 1 days;
    /// @notice LP that always stays here; the deployer sends it once at launch.
    uint256 public constant SEED = 1e15;

    IUniswapV2Pair public immutable pair;
    IERC20 public immutable weth;
    IERC20 public immutable token;
    address private immutable deployer;
    RewardPool public farm;
    RewardPool public staking;
    uint256 public lastDistribution;
    address public recipient;
    address public pendingRecipient;

    event Distributed(address indexed asset, uint256 toFarm, uint256 toStaking, uint256 toRecipient);
    event RecipientProposed(address indexed next);
    event RecipientChanged(address indexed next);

    constructor(IUniswapV2Pair pair_, IERC20 weth_, IERC20 token_, address recipient_) {
        require(recipient_ != address(0), "zero recipient");
        pair = pair_;
        weth = weth_;
        token = token_;
        recipient = recipient_;
        deployer = msg.sender;
    }

    /// @notice Once only, at deployment. After that nobody can change where rewards go.
    function initialize(RewardPool farm_, RewardPool staking_) external {
        require(msg.sender == deployer && address(farm) == address(0), "done");
        require(farm_.distributor() == address(this) && staking_.distributor() == address(this), "bad pool");
        farm = farm_;
        staking = staking_;
        IERC20[2] memory assets = [weth, token];
        for (uint256 i; i < 2; ++i) {
            assets[i].forceApprove(address(farm_), type(uint256).max);
            assets[i].forceApprove(address(staking_), type(uint256).max);
        }
    }

    /// @notice Anyone may call this.
    function distribute() external {
        require(address(farm) != address(0), "not ready");
        require(block.timestamp >= lastDistribution + INTERVAL, "too soon");
        lastDistribution = block.timestamp;
        // Uniswap V2 mints the protocol fee only on a mint or burn. A small burn triggers it,
        // then a second burn cashes out everything except SEED, kept for the next trigger.
        _burn(pair.balanceOf(address(this)) / 100);
        uint256 lp = pair.balanceOf(address(this));
        if (lp > SEED) _burn(lp - SEED);
        _split(weth);
        _split(token);
    }

    function _burn(uint256 lp) private {
        IERC20(address(pair)).safeTransfer(address(pair), lp);
        pair.burn(address(this));
    }

    function _split(IERC20 asset) private {
        uint256 amount = asset.balanceOf(address(this));
        // Small amounts are held back: updating the stream too often only delays rewards.
        if (amount < 1e12) return;
        uint256 toFarm = amount * FARM_BPS / 10_000;
        uint256 toStaking = amount * STAKE_BPS / 10_000;
        uint256 toRecipient = amount - toFarm - toStaking;
        farm.notifyReward(address(asset), toFarm);
        staking.notifyReward(address(asset), toStaking);
        asset.safeTransfer(recipient, toRecipient);
        emit Distributed(address(asset), toFarm, toStaking, toRecipient);
    }

    function proposeRecipient(address next) external {
        require(msg.sender == recipient, "not recipient");
        pendingRecipient = next;
        emit RecipientProposed(next);
    }

    function acceptRecipient() external {
        require(msg.sender == pendingRecipient, "not pending");
        recipient = msg.sender;
        pendingRecipient = address(0);
        emit RecipientChanged(msg.sender);
    }
}
