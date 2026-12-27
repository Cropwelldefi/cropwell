// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

interface IWETH is IERC20 {
    function deposit() external payable;
    function withdraw(uint256) external;
}

/// @notice A farm for many tokens (single tokens and LP), one pool per token.
///         - Rewards are paid in WETH and come only from money already paid in through `fund`.
///           The contract cannot mint or promise more than that.
///         - A new pool or a change of weight is announced first and takes effect after 2 days.
///         - The owner cannot take deposits or rewards, and cannot block withdrawals.
contract MultiFarm is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Pool {
        IERC20 token;
        uint256 weight;
        uint256 total;
        uint256 globalPaid; // perWeight when the pool was last updated
        uint256 perShare; // scaled by SCALE
    }

    struct User {
        uint256 amount;
        uint256 paid;
        uint256 accrued;
    }

    uint256 private constant SCALE = 1e30;
    uint256 public constant DURATION = 7 days;
    uint256 public constant DELAY = 2 days;
    uint256 public constant MAX_POOLS = 50;
    uint256 public constant MAX_WEIGHT = 10_000;

    IWETH public immutable weth;
    Pool[] public pools;
    mapping(address => uint256) private poolIdPlusOne;
    mapping(uint256 => mapping(address => User)) public users;

    uint256 public totalWeight;
    uint256 public rate; // WETH per second, scaled by SCALE
    uint256 public finish;
    uint256 public last;
    uint256 public perWeight; // scaled by SCALE
    /// @notice WETH waiting for the next period (small amounts and the share of empty pools), scaled by SCALE.
    uint256 public carry;

    /// @notice Earliest time a change of weight may be carried out, per (token, weight).
    mapping(address => mapping(uint256 => uint256)) public readyAt;

    /// @notice All money ever paid in; the upper limit of all rewards.
    uint256 public totalFunded;

    event Funded(address indexed from, uint256 amount);
    event PeriodStarted(uint256 amount, uint256 finish);
    event WeightProposed(address indexed token, uint256 weight, uint256 readyAt);
    event WeightCancelled(address indexed token, uint256 weight);
    event WeightSet(uint256 indexed pid, address indexed token, uint256 weight);
    event Deposited(uint256 indexed pid, address indexed user, uint256 amount);
    event Withdrawn(uint256 indexed pid, address indexed user, uint256 amount);
    event Claimed(uint256 indexed pid, address indexed user, uint256 amount);

    constructor(IWETH weth_, address owner_, IERC20[] memory tokens, uint256[] memory weights)
        payable
        Ownable(owner_)
    {
        require(tokens.length == weights.length, "length");
        weth = weth_;
        last = block.timestamp;
        for (uint256 i; i < tokens.length; ++i) _setWeight(tokens[i], weights[i]);
        if (msg.value > 0) {
            weth_.deposit{value: msg.value}();
            carry = msg.value * SCALE;
            totalFunded = msg.value;
            emit Funded(msg.sender, msg.value);
            _roll();
        }
    }

    receive() external payable {
        require(msg.sender == address(weth), "use depositETH");
    }

    // ---- Reward money ----

    /// @notice Anyone may add money. It cannot be taken back.
    function fund(uint256 amount) external nonReentrant {
        require(amount > 0, "zero");
        IERC20(address(weth)).safeTransferFrom(msg.sender, address(this), amount);
        carry += amount * SCALE;
        totalFunded += amount;
        emit Funded(msg.sender, amount);
        _roll();
    }

    /// @notice Starts a new period from the waiting money. Anyone may call this.
    function roll() external nonReentrant {
        _roll();
    }

    /// @dev A running period is replaced only if the rate does not fall, so small amounts
    ///      cannot be used to stretch other people's rewards.
    function _roll() private {
        _updateGlobal();
        uint256 left = finish > block.timestamp ? (finish - block.timestamp) * rate : 0;
        uint256 next = (left + carry) / DURATION;
        if (carry == 0 || next == 0 || (left > 0 && next < rate)) return;
        carry = 0;
        rate = next;
        finish = block.timestamp + DURATION;
        emit PeriodStarted(next * DURATION / SCALE, finish);
    }

    // ---- Users ----

    function deposit(uint256 pid, uint256 amount) external nonReentrant {
        _checkpoint(pid, msg.sender);
        IERC20 token = pools[pid].token;
        uint256 before = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        // Tokens that take a tax on transfers are refused.
        require(token.balanceOf(address(this)) - before == amount, "unsupported token");
        _credit(pid, amount);
    }

    function depositETH() external payable nonReentrant {
        uint256 pid = poolOf(address(weth));
        _checkpoint(pid, msg.sender);
        weth.deposit{value: msg.value}();
        _credit(pid, msg.value);
    }

    /// @notice Always works. Does not depend on reward money; rewards are claimed separately.
    function withdraw(uint256 pid, uint256 amount) external nonReentrant {
        _debit(pid, amount);
        pools[pid].token.safeTransfer(msg.sender, amount);
    }

    function withdrawETH(uint256 amount) external nonReentrant {
        _debit(poolOf(address(weth)), amount);
        weth.withdraw(amount);
        (bool ok,) = msg.sender.call{value: amount}("");
        require(ok, "ETH rejected");
    }

    function claim(uint256 pid) external nonReentrant returns (uint256 amount) {
        amount = _take(pid);
        if (amount > 0) IERC20(address(weth)).safeTransfer(msg.sender, amount);
    }

    function claimMany(uint256[] calldata pids) external nonReentrant returns (uint256 sum) {
        for (uint256 i; i < pids.length; ++i) sum += _take(pids[i]);
        if (sum > 0) IERC20(address(weth)).safeTransfer(msg.sender, sum);
    }

    // ---- Pool list ----

    function proposeWeight(address token, uint256 weight) external onlyOwner {
        require(token.code.length > 0 && weight <= MAX_WEIGHT, "bad config");
        readyAt[token][weight] = block.timestamp + DELAY;
        emit WeightProposed(token, weight, block.timestamp + DELAY);
    }

    function cancelWeight(address token, uint256 weight) external onlyOwner {
        delete readyAt[token][weight];
        emit WeightCancelled(token, weight);
    }

    function executeWeight(address token, uint256 weight) external onlyOwner nonReentrant {
        uint256 t = readyAt[token][weight];
        require(t != 0 && block.timestamp >= t, "not ready");
        delete readyAt[token][weight];
        _setWeight(IERC20(token), weight);
    }

    // ---- Views ----

    function rewardToken() external view returns (address) {
        return address(weth);
    }

    /// @return token deposit token
    /// @return deposited total deposits
    /// @return dailyReward WETH (wei) per day for this pool at the current rate; zero once the period is over
    /// @return endTime end of the reward period
    /// @return weight pool weight
    function poolInfo(uint256 pid)
        external
        view
        returns (address token, uint256 deposited, uint256 dailyReward, uint256 endTime, uint256 weight)
    {
        Pool storage p = pools[pid];
        dailyReward = block.timestamp < finish && totalWeight > 0 ? rate * 1 days * p.weight / totalWeight / SCALE : 0;
        return (address(p.token), p.total, dailyReward, finish, p.weight);
    }

    function userInfo(uint256 pid, address user) external view returns (uint256 deposited, uint256 pending) {
        return (users[pid][user].amount, earned(pid, user));
    }

    function poolCount() external view returns (uint256) {
        return pools.length;
    }

    function poolOf(address token) public view returns (uint256) {
        uint256 id = poolIdPlusOne[token];
        require(id != 0, "no pool");
        return id - 1;
    }

    /// @notice WETH rewards that `user` can claim in pool `pid`.
    function earned(uint256 pid, address user) public view returns (uint256) {
        Pool memory p = pools[pid];
        User memory u = users[pid][user];
        if (p.total > 0) p.perShare += p.weight * (_perWeightNow() - p.globalPaid) / p.total;
        return (u.accrued + u.amount * (p.perShare - u.paid)) / SCALE;
    }

    // ---- Internal ----

    function _perWeightNow() private view returns (uint256) {
        uint256 end = block.timestamp < finish ? block.timestamp : finish;
        return end > last && totalWeight > 0 ? perWeight + (end - last) * rate / totalWeight : perWeight;
    }

    function _updateGlobal() private {
        uint256 end = block.timestamp < finish ? block.timestamp : finish;
        if (end > last) {
            if (totalWeight > 0) perWeight += (end - last) * rate / totalWeight;
            else carry += (end - last) * rate;
        }
        last = block.timestamp;
    }

    function _updatePool(uint256 pid) private {
        _updateGlobal();
        Pool storage p = pools[pid];
        uint256 reward = p.weight * (perWeight - p.globalPaid);
        p.globalPaid = perWeight;
        if (reward == 0) return;
        if (p.total > 0) p.perShare += reward / p.total;
        else carry += reward; // empty pool: its share is used in the next period
    }

    function _checkpoint(uint256 pid, address user) private {
        _updatePool(pid);
        User storage u = users[pid][user];
        uint256 perShare = pools[pid].perShare;
        u.accrued += u.amount * (perShare - u.paid);
        u.paid = perShare;
    }

    function _take(uint256 pid) private returns (uint256 amount) {
        _checkpoint(pid, msg.sender);
        User storage u = users[pid][msg.sender];
        amount = u.accrued / SCALE;
        u.accrued -= amount * SCALE;
        emit Claimed(pid, msg.sender, amount);
    }

    function _credit(uint256 pid, uint256 amount) private {
        require(amount > 0, "zero");
        pools[pid].total += amount;
        users[pid][msg.sender].amount += amount;
        emit Deposited(pid, msg.sender, amount);
        if (block.timestamp >= finish) _roll();
    }

    function _debit(uint256 pid, uint256 amount) private {
        require(amount > 0, "zero");
        _checkpoint(pid, msg.sender);
        users[pid][msg.sender].amount -= amount;
        pools[pid].total -= amount;
        emit Withdrawn(pid, msg.sender, amount);
    }

    function _setWeight(IERC20 token, uint256 weight) private {
        require(address(token).code.length > 0 && weight <= MAX_WEIGHT, "bad config");
        uint256 id = poolIdPlusOne[address(token)];
        if (id == 0) {
            require(pools.length < MAX_POOLS, "too many pools");
            _updateGlobal();
            pools.push(Pool(token, 0, 0, perWeight, 0));
            id = pools.length;
            poolIdPlusOne[address(token)] = id;
        } else {
            _updatePool(id - 1);
        }
        Pool storage p = pools[id - 1];
        totalWeight = totalWeight - p.weight + weight;
        p.weight = weight;
        emit WeightSet(id - 1, address(token), weight);
    }
}
