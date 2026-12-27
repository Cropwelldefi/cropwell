// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IUniswapV2Pair} from "./interfaces/IUniswapV2.sol";

/// @notice Time-weighted average price (TWAP) of TOKEN in WETH, over at least 30 minutes, from the Uniswap V2 pair.
contract PairOracle {
    uint32 public constant PERIOD = 30 minutes;
    IUniswapV2Pair public immutable pair;
    address public immutable token;
    bool private immutable tokenIs0;

    uint256 public cumulativeLast;
    uint32 public timestampLast;
    /// @notice WETH per TOKEN, in UQ112x112 format. Zero until the first window is complete.
    uint256 public averageX112;

    event Updated(uint256 averageX112, uint32 elapsed);

    error NotReady();

    constructor(IUniswapV2Pair pair_, address token_) {
        pair = pair_;
        token = token_;
        tokenIs0 = pair_.token0() == token_;
        require(tokenIs0 || pair_.token1() == token_, "token not in pair");
        (cumulativeLast, timestampLast) = _current();
    }

    /// @notice Anyone may call this. Does nothing while the window is not complete.
    function update() public returns (bool) {
        (uint256 cumulative, uint32 ts) = _current();
        unchecked {
            uint32 elapsed = ts - timestampLast; // uint32 overflow is expected here
            if (elapsed < PERIOD) return false;
            averageX112 = (cumulative - cumulativeLast) / elapsed;
            cumulativeLast = cumulative;
            timestampLast = ts;
            emit Updated(averageX112, elapsed);
        }
        return true;
    }

    /// @notice Value of `amount` TOKEN in WETH at the TWAP.
    function quote(uint256 amount) public view returns (uint256) {
        if (averageX112 == 0) revert NotReady();
        return (averageX112 * amount) >> 112;
    }

    function spot(uint256 amount) public view returns (uint256) {
        (uint256 t, uint256 w) = reserves();
        return amount * w / t;
    }

    function reserves() public view returns (uint256 tokenReserve, uint256 wethReserve) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        return tokenIs0 ? (r0, r1) : (r1, r0);
    }

    /// @notice True if the spot price differs from the TWAP by at most `bps`.
    function withinDeviation(uint256 bps) external view returns (bool) {
        uint256 a = quote(1e18);
        uint256 s = spot(1e18);
        uint256 diff = a > s ? a - s : s - a;
        return diff * 10_000 <= a * bps;
    }

    function _current() private view returns (uint256 cumulative, uint32 ts) {
        ts = uint32(block.timestamp);
        cumulative = tokenIs0 ? pair.price0CumulativeLast() : pair.price1CumulativeLast();
        (uint112 r0, uint112 r1, uint32 last) = pair.getReserves();
        require(r0 != 0 && r1 != 0, "no liquidity");
        if (last != ts) {
            (uint256 num, uint256 den) = tokenIs0 ? (uint256(r1), uint256(r0)) : (uint256(r0), uint256(r1));
            unchecked {
                cumulative += ((num << 112) / den) * uint32(ts - last);
            }
        }
    }
}
