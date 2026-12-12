// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

/// @dev Minimal Uniswap-V3-style SwapRouter surface (Uniswap / SushiSwap /
///      PancakeSwap V3 routers share this exactInputSingle shape).
interface IV3Router {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(
        ExactInputSingleParams calldata params
    ) external payable returns (uint256 amountOut);
}

/// @dev Minimal Uniswap-V2-style router surface (Uniswap / Sushi / Camelot V2).
interface IV2Router {
    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts);
}
