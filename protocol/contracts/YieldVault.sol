// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC4626} from "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IUniswapV2Router} from "./interfaces/IUniswapV2.sol";
import {RewardPool} from "./RewardPool.sol";
import {PairOracle} from "./PairOracle.sol";

/// @notice ERC-4626 vault for LP tokens. Puts the LP in the farm and turns its rewards into more LP.
///         No admin and no vault fee. New gains are released gradually over 1 day, so they cannot
///         be grabbed with a quick deposit and withdrawal.
contract YieldVault is ERC4626, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant UNLOCK = 1 days;
    uint256 public constant MAX_DEVIATION_BPS = 200;

    RewardPool public immutable farm;
    IUniswapV2Router public immutable router;
    PairOracle public immutable oracle;
    IERC20 public immutable weth;
    IERC20 public immutable token;

    uint256 private lockedAmount;
    uint256 private lockedAt;

    event Compounded(uint256 lpAdded);

    constructor(RewardPool farm_, IUniswapV2Router router_, PairOracle oracle_, IERC20 weth_, IERC20 token_)
        ERC20("LP Yield Vault", "yvLP")
        ERC4626(farm_.stakingToken())
    {
        farm = farm_;
        router = router_;
        oracle = oracle_;
        weth = weth_;
        token = token_;
        IERC20(asset()).forceApprove(address(farm_), type(uint256).max);
        weth_.forceApprove(address(router_), type(uint256).max);
        token_.forceApprove(address(router_), type(uint256).max);
    }

    function totalAssets() public view override returns (uint256) {
        return farm.balanceOf(address(this)) - lockedProfit();
    }

    function lockedProfit() public view returns (uint256) {
        uint256 elapsed = block.timestamp - lockedAt;
        return elapsed >= UNLOCK ? 0 : lockedAmount * (UNLOCK - elapsed) / UNLOCK;
    }

    /// @notice Anyone may call this. Refused if the spot price differs from the TWAP by more than 2%.
    function compound() external nonReentrant returns (uint256 lp) {
        oracle.update();
        require(oracle.withinDeviation(MAX_DEVIATION_BPS), "price moved");
        farm.claim();
        uint256 w = weth.balanceOf(address(this));
        uint256 t = token.balanceOf(address(this));
        if (w < 1e9 || t < 1e9) return 0;
        // What is left of either asset stays here for the next round.
        (,, lp) = router.addLiquidity(address(weth), address(token), w, t, 0, 0, address(this), block.timestamp);
        lockedAmount = lockedProfit() + lp;
        lockedAt = block.timestamp;
        farm.stake(lp);
        emit Compounded(lp);
    }

    function _deposit(address caller, address receiver, uint256 assets, uint256 shares) internal override nonReentrant {
        super._deposit(caller, receiver, assets, shares);
        farm.stake(assets);
    }

    function _withdraw(address caller, address receiver, address owner, uint256 assets, uint256 shares)
        internal
        override
        nonReentrant
    {
        farm.withdraw(assets);
        super._withdraw(caller, receiver, owner, assets, shares);
    }

    function _decimalsOffset() internal pure override returns (uint8) {
        return 6;
    }
}
