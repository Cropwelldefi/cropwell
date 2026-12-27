// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @notice Deposit a token and receive part of the swap fees in two assets (WETH and the project token).
///         No emissions: rewards come only from what FeeCollector sends.
///         Rewards flow evenly over 7 days. No admin and no lock on deposits.
contract RewardPool is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Stream {
        uint256 rate; // per second, times 1e18
        uint64 finish;
        uint64 last;
        uint256 perToken; // accumulator, times 1e18
    }

    uint256 public constant DURATION = 7 days;
    IERC20 public immutable stakingToken;
    address public immutable distributor;
    address[2] public rewardTokens;

    uint256 public totalStaked;
    mapping(address => uint256) public balanceOf;
    mapping(address => Stream) public streams;
    mapping(address => mapping(address => uint256)) private paid;
    mapping(address => mapping(address => uint256)) private accrued;

    event Staked(address indexed user, uint256 amount);
    event Withdrawn(address indexed user, uint256 amount);
    event RewardPaid(address indexed user, address indexed token, uint256 amount);
    event RewardAdded(address indexed token, uint256 amount);

    constructor(IERC20 staking, address weth, address token, address distributor_) {
        stakingToken = staking;
        rewardTokens = [weth, token];
        distributor = distributor_;
    }

    modifier update(address user) {
        for (uint256 i; i < 2; ++i) _update(rewardTokens[i], user);
        _;
    }

    function stake(uint256 amount) external nonReentrant update(msg.sender) {
        require(amount > 0, "zero");
        totalStaked += amount;
        balanceOf[msg.sender] += amount;
        stakingToken.safeTransferFrom(msg.sender, address(this), amount);
        emit Staked(msg.sender, amount);
    }

    function withdraw(uint256 amount) public nonReentrant update(msg.sender) {
        require(amount > 0, "zero");
        balanceOf[msg.sender] -= amount;
        totalStaked -= amount;
        stakingToken.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    function claim() public nonReentrant update(msg.sender) {
        for (uint256 i; i < 2; ++i) {
            address t = rewardTokens[i];
            uint256 amount = accrued[t][msg.sender];
            if (amount == 0) continue;
            accrued[t][msg.sender] = 0;
            IERC20(t).safeTransfer(msg.sender, amount);
            emit RewardPaid(msg.sender, t, amount);
        }
    }

    function exit() external {
        withdraw(balanceOf[msg.sender]);
        claim();
    }

    /// @dev Pulls `amount` from FeeCollector and streams it over 7 days.
    function notifyReward(address token, uint256 amount) external nonReentrant {
        require(msg.sender == distributor, "not distributor");
        require(token == rewardTokens[0] || token == rewardTokens[1], "bad token");
        _update(token, address(0));
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        Stream storage s = streams[token];
        uint256 left = s.finish > block.timestamp ? (s.finish - block.timestamp) * s.rate : 0;
        s.rate = (amount * 1e18 + left) / DURATION;
        s.last = uint64(block.timestamp);
        s.finish = uint64(block.timestamp + DURATION);
        emit RewardAdded(token, amount);
    }

    function earned(address user, address token) public view returns (uint256) {
        Stream memory s = streams[token];
        uint256 per = s.perToken;
        if (totalStaked != 0) {
            uint256 end = Math.min(block.timestamp, s.finish);
            if (end > s.last) per += (end - s.last) * s.rate / totalStaked;
        }
        return accrued[token][user] + balanceOf[user] * (per - paid[token][user]) / 1e18;
    }

    function _update(address token, address user) private {
        Stream storage s = streams[token];
        uint256 end = Math.min(block.timestamp, s.finish);
        if (end > s.last) {
            if (totalStaked != 0) {
                s.perToken += (end - s.last) * s.rate / totalStaked;
                s.last = uint64(end);
            } else {
                // No depositors: move the stream along so its rewards are not lost.
                s.finish += uint64(block.timestamp - s.last);
                s.last = uint64(block.timestamp);
            }
        }
        if (user != address(0)) {
            accrued[token][user] += balanceOf[user] * (s.perToken - paid[token][user]) / 1e18;
            paid[token][user] = s.perToken;
        }
    }
}
