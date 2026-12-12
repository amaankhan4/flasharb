// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import {
    IAavePool,
    IERC20,
    IFlashLoanReceiver
} from "./interfaces/IFlashLoan.sol";
import { IV2Router, IV3Router } from "./interfaces/IDexRouters.sol";

/// @title FlashArbExecutor
/// @notice Aave V3-compatible flash-loan receiver that executes a two-leg
///         arbitrage cycle (buy base on one DEX, sell it on another) and
///         reverts unless the cycle clears `amount + premium + minProfit`.
/// @dev The contract never holds funds between transactions: any leftover
///      after repayment is profit for the owner to withdraw via `rescue`.
///      Empty `params` keep the M1 behaviour (no swaps; caller pre-funds).
contract FlashArbExecutor is IFlashLoanReceiver {
    /// @notice Strategy parameters for one two-leg cycle, abi-encoded into
    ///         the flash-loan `params`. Field order is the wire format; the
    ///         bot-side encoder (`bot/src/executor-params.ts`) must match.
    struct StrategyParams {
        address baseToken; // intermediate asset bought with the loan
        address buyRouter; // DEX router for leg 1 (loan asset -> base)
        uint24 buyFee; // V3 fee tier; ignored for V2 buys
        bool buyIsV3;
        address sellRouter; // DEX router for leg 2 (base -> loan asset)
        uint24 sellFee; // V3 fee tier; ignored for V2 sells
        bool sellIsV3;
        uint256 minProfit; // required profit in loan-asset units
        uint256 deadline; // unix seconds; 0 means "no deadline"
    }

    address public immutable pool;
    address public immutable owner;
    bool public paused;

    bool private _flashLoanActive;

    event FlashLoanRequested(address indexed asset, uint256 amount);
    event FlashLoanExecuted(
        address indexed asset,
        uint256 amount,
        uint256 premium
    );
    event ArbitrageExecuted(
        address indexed baseToken,
        uint256 amountIn,
        uint256 baseOut,
        uint256 amountOut,
        uint256 profit
    );
    event PausedSet(bool paused);

    error NotOwner();
    error NotPool();
    error InvalidInitiator();
    error AlreadyActive();
    error NothingToRescue();
    error IsPaused();
    error InvalidParams();
    error DeadlinePassed();
    error InsufficientProfit(uint256 actualOut, uint256 requiredOut);

    constructor(address pool_) {
        require(pool_ != address(0), "pool is zero");
        pool = pool_;
        owner = msg.sender;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier nonReentrant() {
        if (_flashLoanActive) revert AlreadyActive();
        _flashLoanActive = true;
        _;
        _flashLoanActive = false;
    }

    /// @notice Starts a flash loan. Only the owner can trigger it.
    /// @param asset Token to borrow (e.g. USDC on Arbitrum).
    /// @param amount Amount to borrow, in token units.
    /// @param params abi-encoded StrategyParams, or empty for a no-op loan.
    function requestFlashLoan(
        address asset,
        uint256 amount,
        bytes calldata params
    ) external onlyOwner nonReentrant {
        if (paused) revert IsPaused();
        emit FlashLoanRequested(asset, amount);
        IAavePool(pool).flashLoanSimple(
            address(this),
            asset,
            amount,
            params,
            0
        );
    }

    /// @notice Pause or resume loan requests (owner only). Rescue stays
    ///         available while paused so funds are never locked in.
    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedSet(paused_);
    }

    /// @notice Called by the pool mid-transaction. Must leave enough of
    ///         `asset` on this contract for the pool to pull `amount + premium`.
    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external override returns (bool) {
        if (msg.sender != pool) revert NotPool();
        if (initiator != address(this)) revert InvalidInitiator();

        _executeStrategy(asset, amount, premium, params);

        // The pool pulls the repayment via transferFrom after this callback.
        // If the balance is insufficient, the whole transaction reverts.
        require(
            IERC20(asset).approve(pool, amount + premium),
            "approve failed"
        );

        emit FlashLoanExecuted(asset, amount, premium);
        return true;
    }

    /// @dev Two-leg cycle: loan asset -> baseToken -> loan asset. Reverts
    ///      unless the final output covers principal + premium + minProfit,
    ///      so a losing cycle can never partially execute.
    function _executeStrategy(
        address asset,
        uint256 amount,
        uint256 premium,
        bytes calldata params
    ) internal virtual {
        if (params.length == 0) return; // M1 no-op path (pre-funded tests)

        StrategyParams memory p = abi.decode(params, (StrategyParams));
        if (
            p.baseToken == address(0) ||
            p.buyRouter == address(0) ||
            p.sellRouter == address(0)
        ) revert InvalidParams();

        uint256 deadline = p.deadline;
        if (deadline != 0) {
            if (block.timestamp > deadline) revert DeadlinePassed();
        } else {
            deadline = type(uint256).max;
        }

        uint256 baseOut = _swap(
            p.buyRouter,
            p.buyIsV3,
            p.buyFee,
            asset,
            p.baseToken,
            amount,
            deadline
        );
        uint256 amountOut = _swap(
            p.sellRouter,
            p.sellIsV3,
            p.sellFee,
            p.baseToken,
            asset,
            baseOut,
            deadline
        );

        uint256 requiredOut = amount + premium + p.minProfit;
        if (amountOut < requiredOut) {
            revert InsufficientProfit(amountOut, requiredOut);
        }

        emit ArbitrageExecuted(
            p.baseToken,
            amount,
            baseOut,
            amountOut,
            amountOut - amount - premium
        );
    }

    /// @dev Approves exactly `amountIn` (never infinite) and measures the
    ///      output by balance delta, so fee-on-transfer style shortfalls
    ///      surface in the profit check instead of silently passing.
    function _swap(
        address router,
        bool isV3,
        uint24 fee,
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 deadline
    ) internal returns (uint256 amountOut) {
        uint256 balanceBefore = IERC20(tokenOut).balanceOf(address(this));
        require(
            IERC20(tokenIn).approve(router, amountIn),
            "approve failed"
        );
        if (isV3) {
            IV3Router(router).exactInputSingle(
                IV3Router.ExactInputSingleParams({
                    tokenIn: tokenIn,
                    tokenOut: tokenOut,
                    fee: fee,
                    recipient: address(this),
                    deadline: deadline,
                    amountIn: amountIn,
                    amountOutMinimum: 0,
                    sqrtPriceLimitX96: 0
                })
            );
        } else {
            address[] memory path = new address[](2);
            path[0] = tokenIn;
            path[1] = tokenOut;
            IV2Router(router).swapExactTokensForTokens(
                amountIn,
                0,
                path,
                address(this),
                deadline
            );
        }
        amountOut = IERC20(tokenOut).balanceOf(address(this)) - balanceBefore;
    }

    /// @notice Recover tokens accidentally sent to this contract.
    /// @dev Must never be callable while a flash loan is in flight.
    function rescue(address token) external onlyOwner {
        if (_flashLoanActive) revert AlreadyActive();
        uint256 balance = IERC20(token).balanceOf(address(this));
        if (balance == 0) revert NothingToRescue();
        require(IERC20(token).transfer(owner, balance), "rescue failed");
    }
}
