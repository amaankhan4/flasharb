import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { encodeAbiParameters } from "viem";

const USDC = 10n ** 6n;
const BASE = 10n ** 18n;
const LOAN_AMOUNT = 1_000n * USDC;
const FEE_BPS = 5n;
const PREMIUM = (LOAN_AMOUNT * FEE_BPS) / 10_000n; // 0.5 USDC

// Rates (amountOut = amountIn * rateE18 / 1e18):
//   buy : 1,000 USDC -> 1 BASE     => rate = 1e27
//   sell: 1 BASE -> 1,100 USDC     => rate = 1.1e9 (gross profit 100 USDC)
const BUY_RATE = 10n ** 27n;
const SELL_RATE = 1_100_000_000n;
const GROSS_OUT = 1_100n * USDC;
const PROFIT = GROSS_OUT - LOAN_AMOUNT - PREMIUM; // 99.5 USDC

interface Params {
  baseToken: `0x${string}`;
  buyRouter: `0x${string}`;
  buyFee: number;
  buyIsV3: boolean;
  sellRouter: `0x${string}`;
  sellFee: number;
  sellIsV3: boolean;
  minProfit: bigint;
  deadline: bigint;
}

const PARAMS_TYPE = {
  type: "tuple",
  components: [
    { name: "baseToken", type: "address" },
    { name: "buyRouter", type: "address" },
    { name: "buyFee", type: "uint24" },
    { name: "buyIsV3", type: "bool" },
    { name: "sellRouter", type: "address" },
    { name: "sellFee", type: "uint24" },
    { name: "sellIsV3", type: "bool" },
    { name: "minProfit", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

function encodeParams(p: Params): `0x${string}` {
  return encodeAbiParameters([PARAMS_TYPE], [
    {
      baseToken: p.baseToken,
      buyRouter: p.buyRouter,
      buyFee: p.buyFee,
      buyIsV3: p.buyIsV3,
      sellRouter: p.sellRouter,
      sellFee: p.sellFee,
      sellIsV3: p.sellIsV3,
      minProfit: p.minProfit,
      deadline: p.deadline,
    },
  ]);
}

describe("FlashArbExecutor — M3 strategy and guardrails", async function () {
  const { viem, networkHelpers } = await network.create();

  async function deployFixture() {
    const loan = await viem.deployContract("MockERC20", [
      "Mock USDC",
      "mUSDC",
      6,
    ]);
    const base = await viem.deployContract("MockERC20", [
      "Mock BASE",
      "mBASE",
      18,
    ]);
    const pool = await viem.deployContract("MockAavePool", [
      loan.address,
      FEE_BPS,
    ]);
    const executor = await viem.deployContract("FlashArbExecutor", [
      pool.address,
    ]);
    const v3Router = await viem.deployContract("MockV3Router");
    const v2Router = await viem.deployContract("MockV2Router");

    await loan.write.mint([pool.address, 1_000_000n * USDC]);
    for (const router of [v3Router, v2Router]) {
      await loan.write.mint([router.address, 1_000_000n * USDC]);
      await base.write.mint([router.address, 1_000_000n * BASE]);
    }
    await v3Router.write.setRate([loan.address, base.address, BUY_RATE]);
    await v3Router.write.setRate([base.address, loan.address, SELL_RATE]);
    await v2Router.write.setRate([loan.address, base.address, BUY_RATE]);
    await v2Router.write.setRate([base.address, loan.address, SELL_RATE]);

    const params = (overrides: Partial<Params> = {}): Params => ({
      baseToken: base.address,
      buyRouter: v3Router.address,
      buyFee: 500,
      buyIsV3: true,
      sellRouter: v3Router.address,
      sellFee: 3000,
      sellIsV3: true,
      minProfit: 10n * USDC,
      deadline: 0n,
      ...overrides,
    });

    return { loan, base, pool, executor, v3Router, v2Router, params };
  }

  it("executes a profitable V3->V3 cycle and retains the profit", async function () {
    const { loan, base, pool, executor, params } =
      await networkHelpers.loadFixture(deployFixture);

    const poolBefore = await loan.read.balanceOf([pool.address]);

    await viem.assertions.emitWithArgs(
      executor.write.requestFlashLoan([
        loan.address,
        LOAN_AMOUNT,
        encodeParams(params()),
      ]),
      executor,
      "ArbitrageExecuted",
      [base.address, LOAN_AMOUNT, BASE, GROSS_OUT, PROFIT],
    );

    assert.equal(await loan.read.balanceOf([pool.address]), poolBefore + PREMIUM);
    assert.equal(await loan.read.balanceOf([executor.address]), PROFIT);
    assert.equal(await base.read.balanceOf([executor.address]), 0n);
  });

  it("reverts when profit is below minProfit", async function () {
    const { loan, executor, params } =
      await networkHelpers.loadFixture(deployFixture);

    await viem.assertions.revertWithCustomError(
      executor.write.requestFlashLoan([
        loan.address,
        LOAN_AMOUNT,
        encodeParams(params({ minProfit: 200n * USDC })),
      ]),
      executor,
      "InsufficientProfit",
    );
    assert.equal(await loan.read.balanceOf([executor.address]), 0n);
  });

  it("reverts a losing cycle atomically", async function () {
    const { loan, executor, v3Router, params } =
      await networkHelpers.loadFixture(deployFixture);

    // Sell rate drops below cost: 1 BASE -> only 900 USDC.
    await v3Router.write.setRate([
      params().baseToken,
      loan.address,
      900_000_000n,
    ]);

    await viem.assertions.revertWithCustomError(
      executor.write.requestFlashLoan([
        loan.address,
        LOAN_AMOUNT,
        encodeParams(params({ minProfit: 0n })),
      ]),
      executor,
      "InsufficientProfit",
    );
  });

  it("reverts after the deadline", async function () {
    const { loan, executor, params } =
      await networkHelpers.loadFixture(deployFixture);

    await viem.assertions.revertWithCustomError(
      executor.write.requestFlashLoan([
        loan.address,
        LOAN_AMOUNT,
        encodeParams(params({ deadline: 1n })),
      ]),
      executor,
      "DeadlinePassed",
    );
  });

  it("mixed V2 buy -> V3 sell route works", async function () {
    const { loan, base, executor, v2Router, params } =
      await networkHelpers.loadFixture(deployFixture);

    await executor.write.requestFlashLoan([
      loan.address,
      LOAN_AMOUNT,
      encodeParams(
        params({
          buyRouter: v2Router.address,
          buyFee: 0,
          buyIsV3: false,
        }),
      ),
    ]);

    assert.equal(await loan.read.balanceOf([executor.address]), PROFIT);
    assert.equal(await base.read.balanceOf([executor.address]), 0n);
  });

  it("pause blocks loans, is owner-only, and rescue still works", async function () {
    const { loan, executor } = await networkHelpers.loadFixture(deployFixture);
    const [owner, attacker] = await viem.getWalletClients();

    await viem.assertions.revertWithCustomError(
      executor.write.setPaused([true], { account: attacker.account }),
      executor,
      "NotOwner",
    );

    await executor.write.setPaused([true]);
    assert.equal(await executor.read.paused(), true);

    await viem.assertions.revertWithCustomError(
      executor.write.requestFlashLoan([loan.address, LOAN_AMOUNT, "0x"]),
      executor,
      "IsPaused",
    );

    // Stray tokens can still be recovered while paused.
    const stray = 7n * USDC;
    await loan.write.mint([executor.address, stray]);
    const ownerBefore = await loan.read.balanceOf([owner.account.address]);
    await executor.write.rescue([loan.address]);
    assert.equal(
      await loan.read.balanceOf([owner.account.address]),
      ownerBefore + stray,
    );
    assert.equal(await loan.read.balanceOf([executor.address]), 0n);

    await executor.write.setPaused([false]);
    assert.equal(await executor.read.paused(), false);
  });
});
