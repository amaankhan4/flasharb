import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeFunctionData, encodeAbiParameters } from "viem";
import { quoterV1Abi, quoterV2Abi } from "../src/abis.ts";
import { TOKENS, type V3VenueConfig } from "../src/config.ts";
import type { Market, PoolRef } from "../src/types.ts";
import { V3Venue } from "../src/venues/v3.ts";

const market: Market = {
  id: "WETH/USDC",
  base: TOKENS.WETH,
  quote: TOKENS.USDC,
  loan: TOKENS.USDC,
};

const pool: PoolRef = {
  marketId: "WETH/USDC",
  venueId: "test-v3",
  venueName: "Test V3",
  kind: "v3",
  address: "0x1000000000000000000000000000000000000000",
  token0: TOKENS.USDC.address,
  token1: TOKENS.WETH.address,
  baseSymbol: "WETH",
  baseDecimals: 18,
  feeBps: 5,
  feeTier: 500,
  label: "Test V3 0.05%",
};

function readyVenue(quoterKind: "v1" | "v2"): V3Venue {
  const config: V3VenueConfig = {
    id: "test-v3",
    name: "Test V3",
    kind: "v3",
    factory: "0x2000000000000000000000000000000000000000",
    quoter: "0x3000000000000000000000000000000000000000",
    quoterKind,
    feeTiers: [500],
  };
  const venue = new V3Venue(config, market);
  const internals = venue as unknown as {
    state: Map<string, { ready: boolean }>;
  };
  internals.state.set(pool.address.toLowerCase(), { ready: true });
  return venue;
}

test("V3 quoteCall encodes flat args for v1 quoters", () => {
  const venue = readyVenue("v1");
  const call = venue.quoteCall(pool, TOKENS.USDC.address, TOKENS.WETH.address, 100_000_000n);
  assert.ok(call);
  assert.equal(call.target, "0x3000000000000000000000000000000000000000");
  const decoded = decodeFunctionData({ abi: quoterV1Abi, data: call.callData });
  assert.equal(decoded.functionName, "quoteExactInputSingle");
  assert.deepEqual(decoded.args, [
    TOKENS.USDC.address,
    TOKENS.WETH.address,
    500,
    100_000_000n,
    0n,
  ]);
});

test("V3 quoteCall encodes struct params for v2 quoters", () => {
  const venue = readyVenue("v2");
  const call = venue.quoteCall(pool, TOKENS.USDC.address, TOKENS.WETH.address, 100_000_000n);
  assert.ok(call);
  const decoded = decodeFunctionData({ abi: quoterV2Abi, data: call.callData });
  assert.equal(decoded.functionName, "quoteExactInputSingle");
  assert.deepEqual(decoded.args, [
    {
      tokenIn: TOKENS.USDC.address,
      tokenOut: TOKENS.WETH.address,
      amountIn: 100_000_000n,
      fee: 500,
      sqrtPriceLimitX96: 0n,
    },
  ]);
});

test("V3 venue never marks a zero-liquidity pool ready (garbage sqrt price trap)", () => {
  const venue = new V3Venue(
    {
      id: "test-v3",
      name: "Test V3",
      kind: "v3",
      factory: "0x2000000000000000000000000000000000000000",
      quoter: "0x3000000000000000000000000000000000000000",
      quoterKind: "v2",
      feeTiers: [2500],
    },
    market,
  );
  (venue.pools as PoolRef[]).push(pool);
  const tasks = venue.stateTasks();
  assert.equal(tasks.length, 4); // slot0, liquidity, balance0, balance1

  const slot0 = encodeAbiParameters(
    [
      { type: "uint160" },
      { type: "int24" },
      { type: "uint16" },
      { type: "uint16" },
      { type: "uint16" },
      { type: "uint8" },
      { type: "bool" },
    ],
    [1n << 159n, 0, 0, 0, 0, 0, false],
  );
  const uint = (v: bigint) => encodeAbiParameters([{ type: "uint256" }], [v]);
  const uint128 = (v: bigint) => encodeAbiParameters([{ type: "uint128" }], [v]);

  tasks[0].decode({ success: true, returnData: slot0 });
  tasks[1].decode({ success: true, returnData: uint128(0n) });
  tasks[2].decode({ success: true, returnData: uint(10n ** 18n) });
  tasks[3].decode({ success: true, returnData: uint(10n ** 6n) });

  assert.equal(venue.isReady(pool), false);
  assert.equal(venue.spotPriceUsd(pool), 0);
  assert.equal(venue.tvlUsd(pool), 0);

  // Same pool with active liquidity becomes ready.
  tasks[1].decode({ success: true, returnData: uint128(1n) });
  assert.equal(venue.isReady(pool), true);
});

test("V3 decodeQuote reads amountOut from v1 and v2 return shapes", () => {
  const venue = readyVenue("v2");
  const oneWord = encodeAbiParameters([{ type: "uint256" }], [123n]);
  const fourWords = encodeAbiParameters(
    [
      { type: "uint256" },
      { type: "uint160" },
      { type: "uint32" },
      { type: "uint256" },
    ],
    [456n, 789n, 1, 999n],
  );
  assert.equal(venue.decodeQuote({ success: true, returnData: oneWord }), 123n);
  assert.equal(venue.decodeQuote({ success: true, returnData: fourWords }), 456n);
  assert.throws(() => venue.decodeQuote({ success: false, returnData: "0x" }));
});
