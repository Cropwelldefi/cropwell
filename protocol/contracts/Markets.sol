// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {FarmFunder} from "./FarmFunder.sol";

interface IPair {
    function token0() external view returns (address);
    function getReserves() external view returns (uint112, uint112, uint32);
    function swap(uint256, uint256, address, bytes calldata) external;
    function mint(address) external returns (uint256);
}

interface IFactory {
    function createPair(address, address) external returns (address);
}

interface IWETH is IERC20 {
    function deposit() external payable;
    function withdraw(uint256) external;
}

/// @notice Test money with no value. Anyone can claim a fixed amount once a day.
contract TestToken is ERC20 {
    uint8 private immutable places;
    uint256 public immutable drip;
    mapping(address => uint256) public lastClaim;

    constructor(string memory name_, string memory symbol_, uint8 places_, uint256 seed, uint256 drip_) ERC20(name_, symbol_) {
        places = places_;
        drip = drip_;
        _mint(msg.sender, seed);
    }

    function decimals() public view override returns (uint8) {
        return places;
    }

    function claim() external {
        require(lastClaim[msg.sender] == 0 || block.timestamp >= lastClaim[msg.sender] + 1 days, "already claimed today");
        lastClaim[msg.sender] = block.timestamp;
        _mint(msg.sender, drip);
    }
}

/// @dev Opens a test token's pool and burns its liquidity.
abstract contract PoolOpener {
    using SafeERC20 for IERC20;

    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    function _open(IFactory factory, IWETH weth_, TestToken token, uint256 wethAmount) internal returns (address pair) {
        pair = factory.createPair(address(token), address(weth_));
        IERC20(address(token)).safeTransfer(pair, token.balanceOf(address(this)));
        IERC20(address(weth_)).safeTransfer(pair, wethAmount);
        IPair(pair).mint(DEAD);
    }
}

/// @notice Practice versions of real-world assets, for test networks only.
///         They copy no real company, fund or issuer, are backed by nothing, and follow no real price.
contract PracticeAssets is PoolOpener {
    address[3] public tokens;
    address[3] public pairs;

    /// @dev The starting prices are arbitrary: 10 shares, half an ounce and 15 bills per ETH.
    constructor(IWETH weth_, IFactory factory) payable {
        require(msg.value >= 3e9, "bad config");
        uint256 each = msg.value / 3;
        weth_.deposit{value: msg.value}();
        _add(factory, weth_, 0, new TestToken("Practice stock, made up (no value)", "tSTOCK", 18, each * 10, 5e18), each);
        _add(factory, weth_, 1, new TestToken("Practice gold (no value)", "tGOLD", 18, each / 2, 5e17), each);
        _add(factory, weth_, 2, new TestToken("Practice treasury bill (no value)", "tBILL", 18, each * 15, 10e18), msg.value - 2 * each);
    }

    function _add(IFactory factory, IWETH weth_, uint256 i, TestToken token, uint256 amount) private {
        tokens[i] = address(token);
        pairs[i] = _open(factory, weth_, token, amount);
    }
}

/// @notice Testnet trading desk. Every token has one pool against WETH, so any pair is at most two pools apart.
///         A fixed fee (`feeBps`) is taken from the asset the trader pays. The farms' part (`farmShareBps`)
///         is turned into WETH for the token farms' reward budget through `farmFunder`; the rest goes straight to `recipient`.
///         No owner: the fee, its split, tokens and pools cannot be changed. Holds no funds between trades.
contract Markets is PoolOpener, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice No deployment can charge more than 0.30%.
    uint256 public constant MAX_FEE_BPS = 30;

    uint256 public immutable feeBps;
    /// @notice The farms' part of the fee, out of 10,000.
    uint256 public immutable farmShareBps;

    IWETH public immutable weth;
    FarmFunder public immutable farmFunder;
    mapping(address => address) public pairOf;
    address[] public tokens;
    address public recipient;
    address public pendingRecipient;

    event Trade(address indexed trader, address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut, uint256 fee);
    event RecipientProposed(address indexed next);
    event RecipientChanged(address indexed next);

    /// @param mainPair the existing project token / WETH pool
    /// @param practice optional set of practice assets that already have pools; address zero for none
    /// @dev The sender must call `farmFunder.setFarm` once the farm exists; until then the farms' share waits there.
    ///      msg.value is split evenly across the three (the last also gets the rounding remainder) test pools; that liquidity is burned.
    ///      The starting prices are arbitrary test prices.
    constructor(IWETH weth_, IFactory factory, address mainToken, address mainPair, address recipient_, PracticeAssets practice, uint256 feeBps_, uint256 farmShareBps_)
        payable
    {
        require(recipient_ != address(0) && msg.value >= 3e9 && feeBps_ <= MAX_FEE_BPS && farmShareBps_ <= 10_000, "bad config");
        feeBps = feeBps_;
        farmShareBps = farmShareBps_;
        weth = weth_;
        recipient = recipient_;
        farmFunder = new FarmFunder(weth_, msg.sender);
        _list(mainToken, mainPair);
        _startAll(factory);
        if (address(practice) != address(0)) for (uint256 i; i < 3; ++i) _list(practice.tokens(i), practice.pairs(i));
    }

    function _startAll(IFactory factory) private {
        uint256 each = msg.value / 3;
        weth.deposit{value: msg.value}();
        // 1,500 test dollars per ETH and 30 ETH per test bitcoin.
        _start(factory, new TestToken("Test USDC (no value)", "tUSDC", 6, each * 1500 / 1e12, 1_000e6), each);
        _start(factory, new TestToken("Test USDT (no value)", "tUSDT", 6, each * 1500 / 1e12, 1_000e6), each);
        _start(factory, new TestToken("Test BTC (no value)", "tWBTC", 8, each / 30 / 1e10, 2e6), msg.value - 2 * each);
    }

    receive() external payable {
        require(msg.sender == address(weth), "use swap");
    }

    function tokenCount() external view returns (uint256) {
        return tokens.length;
    }

    /// @notice Address zero means ETH. `out` is after both the pool fee and the trading fee.
    function quote(address tokenIn, address tokenOut, uint256 amountIn) public view returns (uint256 out, uint256 fee) {
        (address a, address b) = _resolve(tokenIn, tokenOut);
        fee = amountIn * feeBps / 10_000;
        out = amountIn - fee;
        if (a != address(weth)) (out,) = _amount(pairOf[a], a, out);
        if (b != address(weth)) (out,) = _amount(pairOf[b], address(weth), out);
    }

    function swap(address tokenIn, address tokenOut, uint256 amountIn, uint256 minOut, address to, uint256 deadline)
        external
        payable
        nonReentrant
        returns (uint256 out)
    {
        require(block.timestamp <= deadline, "expired");
        require(amountIn > 0 && to != address(0), "zero");
        (address a, address b) = _resolve(tokenIn, tokenOut);
        // Pays in what earlier trades collected. A failure here never blocks the trade.
        if (farmFunder.due()) try farmFunder.flush() {} catch {}
        uint256 fee = amountIn * feeBps / 10_000;
        out = amountIn - fee;
        _takeInput(tokenIn, a == address(weth) ? pairOf[b] : pairOf[a], amountIn, fee);

        if (a != address(weth)) out = _hop(pairOf[a], a, out, b != address(weth) ? pairOf[b] : tokenOut == address(0) ? address(this) : to);
        if (b != address(weth)) out = _hop(pairOf[b], address(weth), out, to);
        require(out >= minOut && out > 0, "price moved past your limit");
        _payFarms(tokenIn, a, _farmPart(fee));
        if (tokenOut == address(0)) {
            weth.withdraw(out);
            (bool ok,) = to.call{value: out}("");
            require(ok, "ETH transfer failed");
        }
        emit Trade(msg.sender, tokenIn, tokenOut, amountIn, out, fee);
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

    function _farmPart(uint256 fee) private view returns (uint256) {
        return fee * farmShareBps / 10_000;
    }

    /// @dev Sends the traded amount to the first pool and the recipient's part of the fee to them.
    function _takeInput(address tokenIn, address first, uint256 amountIn, uint256 fee) private {
        uint256 cut = fee - _farmPart(fee);
        if (tokenIn == address(0)) {
            require(msg.value == amountIn, "wrong value");
            weth.deposit{value: amountIn}();
            // A recipient that cannot take ETH gets WETH, so it can never block trading.
            IERC20(address(weth)).safeTransfer(first, amountIn - fee);
            _payEth(recipient, cut);
        } else {
            require(msg.value == 0, "wrong value");
            IERC20(tokenIn).safeTransferFrom(msg.sender, recipient, cut);
            IERC20(tokenIn).safeTransferFrom(msg.sender, first, amountIn - fee);
        }
    }

    /// @dev Runs after the trade, so turning the share into WETH does not change the trader's price.
    ///      That conversion has no price limit: only the farms' small share is exposed to price manipulation.
    function _payFarms(address tokenIn, address a, uint256 share) private {
        if (share == 0) return;
        if (tokenIn == address(0)) {
            IERC20(address(weth)).safeTransfer(address(farmFunder), share);
        } else if (a == address(weth)) {
            IERC20(tokenIn).safeTransferFrom(msg.sender, address(farmFunder), share);
        } else {
            (uint256 worth,) = _amount(pairOf[a], a, share);
            // Too small to buy any WETH: it goes to the recipient instead of blocking the trade.
            IERC20(tokenIn).safeTransferFrom(msg.sender, worth == 0 ? recipient : pairOf[a], share);
            if (worth > 0) _hop(pairOf[a], a, share, address(farmFunder));
        }
    }

    function _payEth(address to, uint256 amount) private {
        if (amount == 0) return;
        weth.withdraw(amount);
        (bool ok,) = to.call{value: amount, gas: 50_000}("");
        if (!ok) {
            weth.deposit{value: amount}();
            IERC20(address(weth)).safeTransfer(to, amount);
        }
    }

    function _resolve(address tokenIn, address tokenOut) private view returns (address a, address b) {
        a = tokenIn == address(0) ? address(weth) : tokenIn;
        b = tokenOut == address(0) ? address(weth) : tokenOut;
        require(a != b && (a == address(weth) || pairOf[a] != address(0)) && (b == address(weth) || pairOf[b] != address(0)), "unknown pair");
    }

    function _amount(address pair, address tokenIn, uint256 amountIn) private view returns (uint256 out, bool zeroIn) {
        zeroIn = IPair(pair).token0() == tokenIn;
        (uint256 r0, uint256 r1,) = IPair(pair).getReserves();
        (uint256 rIn, uint256 rOut) = zeroIn ? (r0, r1) : (r1, r0);
        uint256 x = amountIn * 997;
        out = x * rOut / (rIn * 1000 + x);
    }

    function _hop(address pair, address tokenIn, uint256 amountIn, address to) private returns (uint256 out) {
        bool zeroIn;
        (out, zeroIn) = _amount(pair, tokenIn, amountIn);
        IPair(pair).swap(zeroIn ? 0 : out, zeroIn ? out : 0, to, "");
    }

    function _list(address token, address pair) private {
        tokens.push(token);
        pairOf[token] = pair;
    }

    function _start(IFactory factory, TestToken token, uint256 wethAmount) private {
        _list(address(token), _open(factory, weth, token, wethAmount));
    }
}
