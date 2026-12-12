// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

/// @dev Minimal ERC20 surface used by the executor and mocks.
///      Production code should use a vetted library (e.g. OpenZeppelin SafeERC20).
interface IERC20 {
    function approve(address spender, uint256 amount) external returns (bool);

    function transfer(address to, uint256 amount) external returns (bool);

    function transferFrom(
        address from,
        address to,
        uint256 amount
    ) external returns (bool);

    function balanceOf(address account) external view returns (uint256);
}

/// @dev Subset of the Aave V3 Pool interface needed for flash loans.
interface IAavePool {
    function flashLoanSimple(
        address receiverAddress,
        address asset,
        uint256 amount,
        bytes calldata params,
        uint16 referralCode
    ) external;
}

/// @dev Callback that a flash-loan receiver must implement.
interface IFlashLoanReceiver {
    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external returns (bool);
}
