// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import { IERC20 } from "../interfaces/IFlashLoan.sol";
import { IV2Router } from "../interfaces/IDexRouters.sol";

/// @notice Test-only V2-router stand-in with configurable fulfilment rates.
///         `setRate(tokenIn, tokenOut, rateE18)` means:
///         amountOut = amountIn * rateE18 / 1e18.
///         The router must hold inventory of the output token (tests mint it).
contract MockV2Router is IV2Router {
    mapping(address => mapping(address => uint256)) public rateE18;

    event Swap(address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut);

    function setRate(address tokenIn, address tokenOut, uint256 rateE18_) external {
        rateE18[tokenIn][tokenOut] = rateE18_;
    }

    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256
    ) external override returns (uint256[] memory amounts) {
        require(path.length == 2, "only single-hop supported");
        uint256 rate = rateE18[path[0]][path[1]];
        require(rate > 0, "no rate configured");
        uint256 amountOut = (amountIn * rate) / 1e18;
        require(amountOut >= amountOutMin, "insufficient output");
        require(
            IERC20(path[0]).transferFrom(msg.sender, address(this), amountIn),
            "transferFrom failed"
        );
        require(IERC20(path[1]).transfer(to, amountOut), "transfer failed");
        amounts = new uint256[](2);
        amounts[0] = amountIn;
        amounts[1] = amountOut;
        emit Swap(path[0], path[1], amountIn, amountOut);
    }
}
