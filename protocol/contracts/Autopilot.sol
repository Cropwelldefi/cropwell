// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FeeCollector} from "./FeeCollector.sol";
import {YieldVault} from "./YieldVault.sol";
import {TeamTakeProfit} from "./TeamTakeProfit.sol";
import {PairOracle} from "./PairOracle.sol";

/// @notice One button for all routine tasks. Holds no funds and has no special rights.
///         A step that is not due yet is skipped and does not stop the others.
contract Autopilot {
    PairOracle public immutable oracle;
    FeeCollector public immutable collector;
    YieldVault public immutable vault;
    TeamTakeProfit public immutable takeProfit;

    event Ran(bool distributed, bool compounded, bool tookProfit);

    constructor(PairOracle o, FeeCollector c, YieldVault v, TeamTakeProfit t) {
        oracle = o;
        collector = c;
        vault = v;
        takeProfit = t;
    }

    function run() external returns (bool distributed, bool compounded, bool tookProfit) {
        oracle.update();
        try collector.distribute() { distributed = true; } catch {}
        try vault.compound() { compounded = true; } catch {}
        try takeProfit.execute() { tookProfit = true; } catch {}
        emit Ran(distributed, compounded, tookProfit);
    }
}
