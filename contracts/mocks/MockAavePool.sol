// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import { IERC20, IFlashLoanReceiver } from "../interfaces/IFlashLoan.sol";

/// @notice Minimal Aave V3 Pool stand-in: single asset, fixed fee, full
///         repayment enforced within the same transaction.
contract MockAavePool {
    IERC20 public immutable asset;
    uint256 public immutable feeBps;

    event FlashLoan(
        address indexed receiver,
        address indexed asset,
        uint256 amount,
        uint256 premium
    );

    constructor(address asset_, uint256 feeBps_) {
        require(asset_ != address(0), "asset is zero");
        require(feeBps_ <= 1_000, "fee too high");
        asset = IERC20(asset_);
        feeBps = feeBps_;
    }

    function flashLoanSimple(
        address receiver,
        address asset_,
        uint256 amount,
        bytes calldata params,
        uint16
    ) external {
        require(asset_ == address(asset), "unsupported asset");
        require(amount > 0, "amount is zero");

        uint256 premium = (amount * feeBps) / 10_000;
        uint256 balanceBefore = asset.balanceOf(address(this));

        require(asset.transfer(receiver, amount), "disburse failed");
        require(
            IFlashLoanReceiver(receiver).executeOperation(
                asset_,
                amount,
                premium,
                msg.sender,
                params
            ),
            "callback failed"
        );
        require(
            asset.transferFrom(receiver, address(this), amount + premium),
            "repayment failed"
        );
        require(
            asset.balanceOf(address(this)) == balanceBefore + premium,
            "invalid repayment"
        );

        emit FlashLoan(receiver, asset_, amount, premium);
    }
}
