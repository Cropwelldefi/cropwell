// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IUniswapV2Router} from "./interfaces/IUniswapV2.sol";
import {PairOracle} from "./PairOracle.sol";

/// @notice The team's allocation, with selling rules that everyone can read:
///         - locked for 180 days, then released evenly over 540 days;
///         - sold only while the market cap (TWAP and spot) is at or above the threshold;
///         - at most once every 24 hours, and at most 0.5% of the pool's project token reserve;
///         - WETH proceeds go straight to `recipient`.
///         After 3 years, `recipient` may withdraw whatever was not sold.
contract TeamTakeProfit is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant CLIFF = 180 days;
    uint256 public constant VESTING = 540 days;
    uint256 public constant FINAL = 1095 days;
    uint256 public constant INTERVAL = 1 days;
    uint256 public constant MAX_POOL_BPS = 50;
    uint256 public constant MAX_SLIPPAGE_BPS = 300;

    IERC20 public immutable token;
    IERC20 public immutable weth;
    IUniswapV2Router public immutable router;
    PairOracle public immutable oracle;
    uint256 public immutable start;
    /// @notice Market cap threshold in WETH, set at deployment.
    uint256 public immutable mcapThreshold;

    uint256 public sold;
    uint256 public lastSale;
    address public recipient;
    address public pendingRecipient;

    event Sold(uint256 tokenAmount, uint256 wethAmount, uint256 marketCap);
    event Withdrawn(uint256 tokenAmount);
    event RecipientProposed(address indexed next);
    event RecipientChanged(address indexed next);

    constructor(
        IERC20 token_, IERC20 weth_, IUniswapV2Router router_, PairOracle oracle_,
        address recipient_, uint256 mcapThreshold_
    ) {
        require(recipient_ != address(0) && mcapThreshold_ > 0, "bad config");
        token = token_;
        weth = weth_;
        router = router_;
        oracle = oracle_;
        recipient = recipient_;
        mcapThreshold = mcapThreshold_;
        start = block.timestamp;
        token_.forceApprove(address(router_), type(uint256).max);
    }

    function marketCap() public view returns (uint256) {
        uint256 supply = token.totalSupply();
        return Math.min(oracle.quote(supply), oracle.spot(supply));
    }

    function vested() public view returns (uint256) {
        uint256 total = token.balanceOf(address(this)) + sold;
        if (block.timestamp < start + CLIFF) return 0;
        uint256 elapsed = block.timestamp - start - CLIFF;
        return elapsed >= VESTING ? total : total * elapsed / VESTING;
    }

    /// @notice Amount that may be sold now by the schedule and the daily limit (market cap not considered).
    function sellable() public view returns (uint256) {
        if (block.timestamp < lastSale + INTERVAL) return 0;
        (uint256 tokenReserve,) = oracle.reserves();
        return Math.min(vested() - sold, tokenReserve * MAX_POOL_BPS / 10_000);
    }

    /// @notice Anyone may call this; the rules are the same for all and proceeds always go to `recipient`.
    function execute() external nonReentrant returns (uint256 out) {
        oracle.update();
        uint256 mcap = marketCap();
        require(mcap >= mcapThreshold, "below threshold");
        uint256 amount = sellable();
        require(amount > 0, "nothing sellable");
        sold += amount;
        lastSale = block.timestamp;
        address[] memory path = new address[](2);
        path[0] = address(token);
        path[1] = address(weth);
        uint256 minOut = oracle.quote(amount) * (10_000 - MAX_SLIPPAGE_BPS) / 10_000;
        out = router.swapExactTokensForTokens(amount, minOut, path, recipient, block.timestamp)[1];
        emit Sold(amount, out, mcap);
    }

    function withdrawAfterFinal() external nonReentrant {
        require(msg.sender == recipient, "not recipient");
        require(block.timestamp >= start + FINAL, "locked");
        uint256 amount = token.balanceOf(address(this));
        token.safeTransfer(recipient, amount);
        emit Withdrawn(amount);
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
