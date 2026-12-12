import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";

const USDC = 10n ** 6n;
const LOAN_AMOUNT = 1_000n * USDC; // 1,000 mUSDC
const FEE_BPS = 5n; // Aave V3 flash-loan fee: 0.05%
const PREMIUM = (LOAN_AMOUNT * FEE_BPS) / 10_000n; // 0.5 mUSDC

describe("FlashArbExecutor — M1 mechanics", async function () {
  const { viem, networkHelpers } = await network.create();

  async function deployFixture() {
    const token = await viem.deployContract("MockERC20", [
      "Mock USDC",
      "mUSDC",
      6,
    ]);
    const pool = await viem.deployContract("MockAavePool", [
      token.address,
      FEE_BPS,
    ]);
    const executor = await viem.deployContract("FlashArbExecutor", [
      pool.address,
    ]);

    // Fund the pool with enough liquidity for several test loans.
    await token.write.mint([pool.address, 1_000_000n * USDC]);

    return { token, pool, executor };
  }

  it("repays principal + premium within one transaction", async function () {
    const { token, pool, executor } =
      await networkHelpers.loadFixture(deployFixture);

    // Simulate the M2 strategy: profit must cover the 0.05% premium.
    await token.write.mint([executor.address, PREMIUM]);

    const poolBefore = await token.read.balanceOf([pool.address]);

    await viem.assertions.emitWithArgs(
      executor.write.requestFlashLoan([token.address, LOAN_AMOUNT, "0x"]),
      executor,
      "FlashLoanExecuted",
      [token.address, LOAN_AMOUNT, PREMIUM],
    );

    // Pool earned exactly the premium; executor holds nothing afterwards.
    assert.equal(
      await token.read.balanceOf([pool.address]),
      poolBefore + PREMIUM,
    );
    assert.equal(await token.read.balanceOf([executor.address]), 0n);
  });

  it("reverts the whole loan when the premium cannot be repaid", async function () {
    const { token, pool, executor } =
      await networkHelpers.loadFixture(deployFixture);

    const poolBefore = await token.read.balanceOf([pool.address]);

    // No pre-funded premium: repayment fails and the entire tx must revert.
    await viem.assertions.revert(
      executor.write.requestFlashLoan([token.address, LOAN_AMOUNT, "0x"]),
    );

    // Atomicity: the disbursed funds never left the pool.
    assert.equal(await token.read.balanceOf([pool.address]), poolBefore);
    assert.equal(await token.read.balanceOf([executor.address]), 0n);
  });

  it("only the owner can request a flash loan", async function () {
    const { token, executor } =
      await networkHelpers.loadFixture(deployFixture);

    const [, attacker] = await viem.getWalletClients();

    await viem.assertions.revertWithCustomError(
      executor.write.requestFlashLoan([token.address, LOAN_AMOUNT, "0x"], {
        account: attacker.account,
      }),
      executor,
      "NotOwner",
    );
  });

  it("rejects callbacks that do not come from the pool", async function () {
    const { token, executor } =
      await networkHelpers.loadFixture(deployFixture);

    await viem.assertions.revertWithCustomError(
      executor.write.executeOperation([
        token.address,
        LOAN_AMOUNT,
        0n,
        executor.address,
        "0x",
      ]),
      executor,
      "NotPool",
    );
  });
});
