import assert from "node:assert/strict";
import { test } from "node:test";
import { computeCosts } from "../src/costs.ts";

test("computeCosts deducts every cost from gross output", () => {
  const breakdown = computeCosts({
    amountIn: 100_000_000n, // 100 USDC
    usdcOut: 100_100_000n, // 100.1 USDC
    premiumBps: 5,
    l1DataFeeUsd: 0.01,
    slippageBps: 10n,
    gasUsdc: 10_000n, // 0.01 USDC
  });

  assert.equal(breakdown.grossUsdc, 100_000n);
  assert.equal(breakdown.premiumUsdc, 50_000n);
  assert.equal(breakdown.l1FeeUsdc, 10_000n);
  assert.equal(breakdown.slippageUsdc, 100_100n);
  assert.equal(
    breakdown.costsUsdc,
    50_000n + 10_000n + 10_000n + 100_100n,
  );
  assert.equal(breakdown.netUsdc, 100_000n - breakdown.costsUsdc);
});

test("a zero-spread cycle is a guaranteed loss", () => {
  const breakdown = computeCosts({
    amountIn: 50_000_000n,
    usdcOut: 50_000_000n,
    premiumBps: 5,
    l1DataFeeUsd: 0.01,
    slippageBps: 10n,
    gasUsdc: 5_000n,
  });
  assert.equal(breakdown.grossUsdc, 0n);
  assert.ok(breakdown.netUsdc < 0n);
});
