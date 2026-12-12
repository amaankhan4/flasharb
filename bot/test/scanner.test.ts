import assert from "node:assert/strict";
import { test } from "node:test";
import { rankPairs } from "../src/scanner.ts";
import type { PoolMetrics, PoolRef } from "../src/types.ts";

function pool(
  address: `0x${string}`,
  label: string,
  feeBps: number,
  spotPriceUsd: number,
  ready = true,
  marketId = "BASE/USDC",
): PoolMetrics {
  const ref: PoolRef = {
    marketId,
    venueId: label.toLowerCase(),
    venueName: label,
    kind: "v2",
    address,
    token0: "0x0000000000000000000000000000000000000001",
    token1: "0x0000000000000000000000000000000000000002",
    baseSymbol: "BASE",
    baseDecimals: 18,
    feeBps,
    label,
  };
  return { pool: ref, tvlUsd: 1_000_000, spotPriceUsd, ready };
}

test("rankPairs orders by spread after fees", () => {
  const cheapLowFee = pool("0x1000000000000000000000000000000000000000", "CheapLowFee", 5, 1_450);
  const expensiveLowFee = pool("0x2000000000000000000000000000000000000000", "ExpensiveLowFee", 5, 1_460);
  const cheapHighFee = pool("0x3000000000000000000000000000000000000000", "CheapHighFee", 100, 1_445);

  const ranked = rankPairs([cheapLowFee, expensiveLowFee, cheapHighFee], 10);
  assert.equal(ranked.length, 6);

  // CheapLowFee -> ExpensiveLowFee: ~69 bps spread - 10 bps fees = ~59 bps edge.
  assert.equal(ranked[0].buy.pool.label, "CheapLowFee");
  assert.equal(ranked[0].sell.pool.label, "ExpensiveLowFee");
  assert.ok(ranked[0].edgeBps > 50);

  // High-fee pool's raw spread is bigger but its edge is smaller.
  const highFeeEdge = ranked.find(
    (pair) =>
      pair.buy.pool.label === "CheapHighFee" &&
      pair.sell.pool.label === "ExpensiveLowFee",
  );
  assert.ok(highFeeEdge);
  assert.ok(highFeeEdge.edgeBps < ranked[0].edgeBps);
});

test("rankPairs ignores identical pools and unready pools", () => {
  const a = pool("0x1000000000000000000000000000000000000000", "A", 30, 1_450);
  const b = pool("0x2000000000000000000000000000000000000000", "B", 5, 1_460);
  const broken = pool(
    "0x3000000000000000000000000000000000000000",
    "Broken",
    5,
    1_500,
    false,
  );
  const ranked = rankPairs([a, b, broken], 10);
  assert.equal(ranked.length, 2);
  assert.ok(
    ranked.every(
      (pair) => pair.buy.pool.address !== pair.sell.pool.address,
    ),
  );
  assert.ok(ranked.every((pair) => pair.buy.ready && pair.sell.ready));
});

test("rankPairs never crosses markets", () => {
  const weth = pool(
    "0x1000000000000000000000000000000000000000",
    "WETH pool",
    5,
    1_450,
    true,
    "WETH/USDC",
  );
  const arb = pool(
    "0x2000000000000000000000000000000000000000",
    "ARB pool",
    5,
    1_500,
    true,
    "ARB/USDC",
  );
  assert.equal(rankPairs([weth, arb], 10).length, 0);
});

test("rankPairs respects topN", () => {
  const pools = [
    pool("0x1000000000000000000000000000000000000000", "A", 5, 1_400),
    pool("0x2000000000000000000000000000000000000000", "B", 5, 1_450),
    pool("0x3000000000000000000000000000000000000000", "C", 5, 1_500),
  ];
  assert.equal(rankPairs(pools, 2).length, 2);
});
