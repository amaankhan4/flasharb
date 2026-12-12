import assert from "node:assert/strict";
import { test } from "node:test";
import { ROUTERS, TOKENS } from "../src/config.ts";
import {
  buildStrategyParams,
  decodeStrategyParams,
  encodeStrategyParams,
  type StrategyParams,
} from "../src/executor-params.ts";
import type { PairResult, PoolRef } from "../src/types.ts";

function poolRef(partial: Partial<PoolRef>): PoolRef {
  return {
    marketId: "WETH/USDC",
    venueId: "uniswap-v3",
    venueName: "Uniswap V3",
    kind: "v3",
    address: "0x1000000000000000000000000000000000000000",
    token0: TOKENS.USDC.address,
    token1: TOKENS.WETH.address,
    baseSymbol: "WETH",
    baseDecimals: 18,
    feeBps: 1,
    feeTier: 100,
    label: "Uniswap V3 0.01%",
    ...partial,
  };
}

function pairResult(partial: Partial<PairResult> = {}): PairResult {
  return {
    marketId: "WETH/USDC",
    buyPool: poolRef({}),
    sellPool: poolRef({
      venueId: "pancake-v3",
      venueName: "PancakeSwap V3",
      feeBps: 5,
      feeTier: 500,
      label: "PancakeSwap V3 0.05%",
      address: "0x2000000000000000000000000000000000000000",
    }),
    sizeUsd: 100,
    amountIn: 100_000_000n,
    baseOut: 0n,
    usdcOut: 0n,
    grossUsdc: 0n,
    premiumUsdc: 0n,
    gasUsdc: 0n,
    l1FeeUsdc: 0n,
    slippageUsdc: 0n,
    costsUsdc: 0n,
    netUsdc: 0n,
    impactBps: 0,
    blockNumber: 0n,
    ...partial,
  };
}

test("buildStrategyParams maps a V3 pair to routers, fees and base token", () => {
  const params = buildStrategyParams(pairResult(), {
    minProfit: 1_000_000n,
    deadline: 123n,
  });
  assert.equal(params.baseToken, TOKENS.WETH.address);
  assert.equal(params.buyRouter, ROUTERS["uniswap-v3"]);
  assert.equal(params.sellRouter, ROUTERS["pancake-v3"]);
  assert.equal(params.buyFee, 100);
  assert.equal(params.sellFee, 500);
  assert.equal(params.buyIsV3, true);
  assert.equal(params.sellIsV3, true);
  assert.equal(params.minProfit, 1_000_000n);
  assert.equal(params.deadline, 123n);
});

test("buildStrategyParams marks V2 legs and zeroes their fee", () => {
  const pair = pairResult({
    buyPool: poolRef({
      venueId: "uniswap-v2",
      venueName: "Uniswap V2",
      kind: "v2",
      feeBps: 30,
      feeTier: undefined,
      label: "Uniswap V2",
    }),
  });
  const params = buildStrategyParams(pair, { minProfit: 0n });
  assert.equal(params.buyIsV3, false);
  assert.equal(params.buyFee, 0);
  assert.equal(params.buyRouter, ROUTERS["uniswap-v2"]);
});

test("buildStrategyParams refuses venues without a configured router", () => {
  const pair = pairResult({
    buyPool: poolRef({ venueId: "sushi-v3", venueName: "SushiSwap V3" }),
  });
  assert.throws(
    () => buildStrategyParams(pair, { minProfit: 0n }),
    /no router configured for venue sushi-v3/,
  );
});

test("strategy params survive an encode/decode round trip", () => {
  const params: StrategyParams = {
    baseToken: TOKENS.WBTC.address,
    buyRouter: ROUTERS["uniswap-v3"],
    buyFee: 500,
    buyIsV3: true,
    sellRouter: ROUTERS["uniswap-v2"],
    sellFee: 0,
    sellIsV3: false,
    minProfit: 42n,
    deadline: 999n,
  };
  const decoded = decodeStrategyParams(encodeStrategyParams(params));
  // Addresses come back checksummed; compare case-insensitively.
  const lower = (p: StrategyParams) => ({
    ...p,
    baseToken: p.baseToken.toLowerCase(),
    buyRouter: p.buyRouter.toLowerCase(),
    sellRouter: p.sellRouter.toLowerCase(),
  });
  assert.deepEqual(lower(decoded), lower(params));
});
