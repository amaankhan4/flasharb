import assert from "node:assert/strict";
import { test } from "node:test";
import {
  gasCostUsdc,
  getAmountOut,
  impactBps,
  quotePerBaseFromReserves,
  quotePerBaseFromSqrtPrice,
  usdToUsdc,
} from "../src/math.ts";

test("getAmountOut matches the Uniswap V2 0.3% formula", () => {
  const reserveIn = 1_000_000n;
  const reserveOut = 2_000_000n;
  const amountIn = 10_000n;
  const feeFactor = 9_970n;
  const expected =
    (amountIn * feeFactor * reserveOut) /
    (reserveIn * 10_000n + amountIn * feeFactor);
  assert.equal(getAmountOut(amountIn, reserveIn, reserveOut, 30), expected);
});

test("getAmountOut rejects impossible inputs and invalid fees", () => {
  assert.equal(getAmountOut(0n, 1n, 1n, 30), 0n);
  assert.equal(getAmountOut(1n, 0n, 1n, 30), 0n);
  assert.equal(getAmountOut(1n, 1n, 0n, 30), 0n);
  assert.throws(() => getAmountOut(1n, 1n, 1n, 10_000), /invalid feeBps/);
});

test("impactBps compares spot with actual output", () => {
  assert.equal(impactBps(1_000n, 990n), 100);
  assert.equal(impactBps(1_000n, 1_000n), 0);
  assert.equal(impactBps(0n, 1n), 0);
  assert.equal(impactBps(1_000n, 1_001n), 0);
});

test("usdToUsdc converts USD to 6-decimal units", () => {
  assert.equal(usdToUsdc(10), 10_000_000n);
  assert.equal(usdToUsdc(10.5), 10_500_000n);
  assert.equal(usdToUsdc(0), 0n);
  assert.throws(() => usdToUsdc(-1), /invalid USD/);
});

test("gasCostUsdc applies gas price and ETH price", () => {
  const gasUnits = 350_000n;
  const gasPriceWei = 20_000_000n; // 0.02 gwei
  const ethPriceE8 = 146_000_000_000n; // $1,460
  assert.equal(gasCostUsdc(gasUnits, gasPriceWei, ethPriceE8), 10_220n);
});

test("V2 spot price derives quote per base for 18- and 8-decimal bases", () => {
  const usdc = 1_460n * 10n ** 6n;
  assert.equal(
    quotePerBaseFromReserves(10n ** 18n, usdc, 18, 6),
    1_460,
  );
  assert.equal(
    quotePerBaseFromReserves(10n ** 8n, 47_000n * 10n ** 6n, 8, 6),
    47_000,
  );
  assert.equal(quotePerBaseFromReserves(0n, usdc, 18, 6), 0);
});

test("V3 spot price adjusts for token decimals and orientation", () => {
  const sqrtPriceX96 = 1n << 96n; // raw token1/token0 = 1
  assert.equal(
    quotePerBaseFromSqrtPrice(sqrtPriceX96, true, 18, 6),
    1e12,
  );
  assert.equal(
    quotePerBaseFromSqrtPrice(sqrtPriceX96, true, 8, 6),
    1e2,
  );
  assert.equal(
    quotePerBaseFromSqrtPrice(sqrtPriceX96, false, 18, 6),
    1e12,
  );
  assert.equal(quotePerBaseFromSqrtPrice(0n, true, 18, 6), 0);
});
