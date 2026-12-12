// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import { IERC20 } from "../interfaces/IFlashLoan.sol";
import { IV3Router } from "../interfaces/IDexRouters.sol";

/// @notice Test-only V3-router stand-in with configurable fulfilment rates.
///         `setRate(tokenIn, tokenOut, rateE18)` means:
///         amountOut = amountIn * rateE18 / 1e18.
///         The router must hold inventory of the output token (tests mint it).
contract MockV3Router is IV3Router {
    mapping(address => mapping(address => uint256)) public rateE18;

    event Swap(address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut);

    function setRate(address tokenIn, address tokenOut, uint256 rateE18_) external {
        rateE18[tokenIn][tokenOut] = rateE18_;
    }

    function exactInputSingle(
        ExactInputSingleParams calldata params
    ) external payable override returns (uint256 amountOut) {
        uint256 rate = rateE18[params.tokenIn][params.tokenOut];
        require(rate > 0, "no rate configured");
        amountOut = (params.amountIn * rate) / 1e18;
        require(
            IERC20(params.tokenIn).transferFrom(
                msg.sender,
                address(this),
                params.amountIn
            ),
            "transferFrom failed"
        );
        require(
            IERC20(params.tokenOut).transfer(params.recipient, amountOut),
            "transfer failed"
        );
        emit Swap(params.tokenIn, params.tokenOut, params.amountIn, amountOut);
    }
}
