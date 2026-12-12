// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import {
    IAavePool,
    IERC20,
    IFlashLoanReceiver
} from "./interfaces/IFlashLoan.sol";

/// @title FlashArbExecutor
/// @notice Minimal Aave V3-compatible flash-loan receiver.
/// @dev M1 scope: borrow and repay only. The arbitrage strategy (DEX swaps)
///      is added in M2. The contract never holds funds between transactions.
contract FlashArbExecutor is IFlashLoanReceiver {
    address public immutable pool;
    address public immutable owner;

    bool private _flashLoanActive;

    event FlashLoanRequested(address indexed asset, uint256 amount);

    event FlashLoanExecuted(
        address indexed asset,
        uint256 amount,
        uint256 premium
    );

    error NotOwner();
    error NotPool();
    error InvalidInitiator();
    error AlreadyActive();
    error NothingToRescue();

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
    /// @param params Strategy parameters (unused in M1).
    function requestFlashLoan(
        address asset,
        uint256 amount,
        bytes calldata params
    ) external onlyOwner nonReentrant {
        emit FlashLoanRequested(asset, amount);
        IAavePool(pool).flashLoanSimple(
            address(this),
            asset,
            amount,
            params,
            0
        );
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

        _executeStrategy(asset, amount, params);

        // The pool pulls the repayment via transferFrom after this callback.
        // If the balance is insufficient, the whole transaction reverts.
        require(
            IERC20(asset).approve(pool, amount + premium),
            "approve failed"
        );

        emit FlashLoanExecuted(asset, amount, premium);
        return true;
    }

    /// @dev M1: intentionally empty. The principal + premium must be covered
    ///      by a pre-funded balance (the tests simulate this as "profit").
    ///      M2 will replace this with the DEX swap strategy and a profit check.
    function _executeStrategy(
        address asset,
        uint256 amount,
        bytes calldata params
    ) internal virtual {
        // Silence unused-parameter warnings until the strategy is implemented.
        asset;
        amount;
        params;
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
