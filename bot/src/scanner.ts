import {
  decodeAbiParameters,
  encodeFunctionData,
  type PublicClient,
} from "viem";
import { aaveOracleAbi, aavePoolAbi } from "./abis.ts";
import { AAVE, COSTS, MARKETS, SCAN, TOKENS } from "./config.ts";
import { computeCosts } from "./costs.ts";
import { gasCostUsdc, impactBps, usdToUsdc } from "./math.ts";
import {
  addressKey,
  call3,
  decodeUint256,
  runTasks,
  sameAddress,
  type DecodeTask,
} from "./multicall.ts";
import type {
  Market,
  PairResult,
  PoolMetrics,
  PoolRef,
  RankedPair,
  ScanResult,
} from "./types.ts";
import type { Venue } from "./venues/types.ts";

export interface ScanOptions {
  /** Markets to evaluate. Defaults to the enabled MARKETS registry. */
  markets?: Market[];
  sizesUsd?: number[];
  /** Top spot-spread pairs to exact-quote per market. */
  topPairs?: number;
  minPoolTvlUsd?: number;
  minProfitUsd?: number;
  maxImpactBps?: number;
  gasUnits?: bigint;
  l1DataFeeUsd?: number;
  slippageBps?: bigint;
  blockNumber?: bigint;
  /** Override the node's gas price (fork networks report a 1 gwei default). */
  gasPriceWei?: bigint;
}

/**
 * Rank every ordered pool pair within a market by spot spread. Exact
 * fees/impact are applied later; this is only a cheap prefilter so we quote a
 * handful of pairs instead of every combination.
 */
export function rankPairs(
  pools: PoolMetrics[],
  topN: number,
): RankedPair[] {
  const pairs: RankedPair[] = [];
  for (const buy of pools) {
    for (const sell of pools) {
      if (buy.pool.marketId !== sell.pool.marketId) continue;
      if (sameAddress(buy.pool.address, sell.pool.address)) continue;
      if (!buy.ready || !sell.ready) continue;
      if (buy.spotPriceUsd <= 0 || sell.spotPriceUsd <= 0) continue;
      const spreadBps =
        (sell.spotPriceUsd / buy.spotPriceUsd - 1) * 10_000;
      const edgeBps =
        spreadBps - buy.pool.feeBps - sell.pool.feeBps;
      pairs.push({ buy, sell, spreadBps, edgeBps });
    }
  }
  pairs.sort((a, b) => b.edgeBps - a.edgeBps);
  return pairs.slice(0, topN);
}

interface SizePoint {
  usd: number;
  amountIn: bigint;
}

interface PendingEvaluation {
  pair: RankedPair;
  market: Market;
  size: SizePoint;
  baseOut: bigint;
  sellKey: string;
  sellVenue: Venue;
}

export async function scan(
  client: PublicClient,
  venues: Venue[],
  options: ScanOptions = {},
): Promise<ScanResult> {
  const markets = options.markets ?? MARKETS;
  const marketsById = new Map(markets.map((market) => [market.id, market]));
  const sizesUsd = options.sizesUsd ?? SCAN.sizesUsd;
  const topPairs = options.topPairs ?? SCAN.topPairs;
  const minPoolTvlUsd = options.minPoolTvlUsd ?? SCAN.minPoolTvlUsd;
  const minProfitUsd = options.minProfitUsd ?? SCAN.minProfitUsd;
  const maxImpactBps = options.maxImpactBps ?? COSTS.maxImpactBps;
  const gasUnits = options.gasUnits ?? COSTS.gasUnits;
  const l1DataFeeUsd = options.l1DataFeeUsd ?? COSTS.l1DataFeeUsd;
  const slippageBps = options.slippageBps ?? COSTS.slippageBps;
  const blockNumber = options.blockNumber ?? (await client.getBlockNumber());

  // Adapters are per (market, venue); the same venue id appears once per market,
  // so resolve by pool address rather than venue id.
  const venueByPool = new Map<string, Venue>();
  for (const venue of venues) {
    for (const pool of venue.pools) {
      venueByPool.set(addressKey(pool.address), venue);
    }
  }
  const venueFor = (pool: PoolRef): Venue => {
    const venue = venueByPool.get(addressKey(pool.address));
    if (!venue) throw new Error(`missing venue adapter for ${pool.address}`);
    return venue;
  };

  const [block, nodeGasPriceWei] = await Promise.all([
    client.getBlock({ blockNumber }),
    client.getGasPrice(),
  ]);
  const gasPriceWei = options.gasPriceWei ?? nodeGasPriceWei;

  // ---- Round 1: system values + every pool's state -----------------------
  let ethPriceE8 = 0n;
  let premiumBps = AAVE.premiumBpsFallback;
  const stateTasks: DecodeTask[] = [
    {
      call: call3(
        AAVE.oracle,
        encodeFunctionData({
          abi: aaveOracleAbi,
          functionName: "getAssetPrice",
          args: [TOKENS.WETH.address],
        }),
        false,
      ),
      decode: (result) => {
        ethPriceE8 = decodeUint256(result.returnData);
      },
    },
    {
      call: call3(
        AAVE.pool,
        encodeFunctionData({
          abi: aavePoolAbi,
          functionName: "FLASHLOAN_PREMIUM_TOTAL",
        }),
      ),
      decode: (result) => {
        if (!result.success || result.returnData === "0x") return;
        const [premium] = decodeAbiParameters(
          [{ type: "uint128" }],
          result.returnData,
        );
        premiumBps = Number(premium);
      },
    },
    ...venues.flatMap((venue) => venue.stateTasks()),
  ];
  await runTasks(client, stateTasks, blockNumber);

  const ethPriceUsd = Number(ethPriceE8) / 1e8;
  if (ethPriceUsd <= 0) {
    throw new Error("Aave oracle returned a zero ETH price; refusing to scan");
  }

  const poolMetrics: PoolMetrics[] = [];
  for (const venue of venues) {
    for (const pool of venue.pools) {
      const isReady = venue.isReady(pool);
      const tvlUsd = isReady ? venue.tvlUsd(pool) : 0;
      const spotPriceUsd = isReady ? venue.spotPriceUsd(pool) : 0;
      poolMetrics.push({
        pool,
        tvlUsd,
        spotPriceUsd,
        ready:
          isReady && tvlUsd >= minPoolTvlUsd && spotPriceUsd > 0,
      });
    }
  }

  const empty = (
    reason: string,
    rankedPairs: RankedPair[] = [],
  ): ScanResult => ({
    blockNumber,
    blockTimestamp: Number(block.timestamp),
    ethPriceUsd,
    gasPriceWei,
    aavePremiumBps: premiumBps,
    markets,
    pools: poolMetrics,
    rankedPairs,
    pairs: [],
    candidates: [],
    best: null,
    reason,
  });

  const activePools = poolMetrics.filter((pool) => pool.ready);
  if (activePools.length < 2) {
    return empty("fewer than two liquid pools");
  }

  // Rank within each market, then keep every market's top N. A global top N
  // would let one busy market starve the others.
  const poolsByMarket = new Map<string, PoolMetrics[]>();
  for (const pool of activePools) {
    const list = poolsByMarket.get(pool.pool.marketId) ?? [];
    list.push(pool);
    poolsByMarket.set(pool.pool.marketId, list);
  }
  const rankedPairs: RankedPair[] = [];
  for (const pools of poolsByMarket.values()) {
    if (pools.length < 2) continue;
    rankedPairs.push(...rankPairs(pools, topPairs));
  }
  rankedPairs.sort((a, b) => b.edgeBps - a.edgeBps);
  if (rankedPairs.length === 0) {
    return empty("no market has two liquid pools");
  }

  const sizes: SizePoint[] = sizesUsd.map((usd) => ({
    usd,
    amountIn: usdToUsdc(usd),
  }));

  // ---- Round 2: exact leg-1 quotes on V3 buy pools ------------------------
  const leg1Scheduled = new Set<string>();
  const leg1Quotes = new Map<string, bigint>();
  const leg1Tasks: DecodeTask[] = [];

  for (const pair of rankedPairs) {
    const market = marketsById.get(pair.buy.pool.marketId);
    if (!market) continue;
    const buyVenue = venueFor(pair.buy.pool);
    for (const size of sizes) {
      const key = `${addressKey(pair.buy.pool.address)}:${size.amountIn}`;
      if (leg1Scheduled.has(key)) continue;
      const call = buyVenue.quoteCall(
        pair.buy.pool,
        market.quote.address,
        market.base.address,
        size.amountIn,
      );
      if (!call) continue; // V2 quotes locally
      leg1Scheduled.add(key);
      leg1Tasks.push({
        call,
        decode: (result) => {
          try {
            leg1Quotes.set(key, buyVenue.decodeQuote(result));
          } catch {
            leg1Quotes.set(key, 0n);
          }
        },
      });
    }
  }
  if (leg1Tasks.length > 0) {
    await runTasks(client, leg1Tasks, blockNumber);
  }

  // ---- Round 3: exact leg-2 quotes on V3 sell pools -----------------------
  const pending: PendingEvaluation[] = [];
  const leg2Scheduled = new Set<string>();
  const leg2Quotes = new Map<string, bigint>();
  const leg2Tasks: DecodeTask[] = [];

  for (const pair of rankedPairs) {
    const market = marketsById.get(pair.sell.pool.marketId);
    if (!market) continue;
    const buyVenue = venueFor(pair.buy.pool);
    const sellVenue = venueFor(pair.sell.pool);
    for (const size of sizes) {
      const baseOut =
        buyVenue.kind === "v2"
          ? buyVenue.quoteLocal(
              pair.buy.pool,
              market.quote.address,
              size.amountIn,
            )
          : (leg1Quotes.get(
              `${addressKey(pair.buy.pool.address)}:${size.amountIn}`,
            ) ?? 0n);
      if (baseOut === 0n) continue;

      const sellKey = `${addressKey(pair.sell.pool.address)}:${baseOut}`;
      const sellCall = sellVenue.quoteCall(
        pair.sell.pool,
        market.base.address,
        market.quote.address,
        baseOut,
      );
      if (sellCall && !leg2Scheduled.has(sellKey)) {
        leg2Scheduled.add(sellKey);
        leg2Tasks.push({
          call: sellCall,
          decode: (result) => {
            try {
              leg2Quotes.set(sellKey, sellVenue.decodeQuote(result));
            } catch {
              leg2Quotes.set(sellKey, 0n);
            }
          },
        });
      }
      pending.push({ pair, market, size, baseOut, sellKey, sellVenue });
    }
  }
  if (leg2Tasks.length > 0) {
    await runTasks(client, leg2Tasks, blockNumber);
  }

  // ---- Accounting ---------------------------------------------------------
  const gasUsdc = gasCostUsdc(gasUnits, gasPriceWei, ethPriceE8);
  const evaluations: PairResult[] = [];

  for (const item of pending) {
    const buyVenue = venueFor(item.pair.buy.pool);
    const usdcOut =
      item.sellVenue.kind === "v2"
        ? item.sellVenue.quoteLocal(
            item.pair.sell.pool,
            item.market.base.address,
            item.baseOut,
          )
        : (leg2Quotes.get(item.sellKey) ?? 0n);
    if (usdcOut === 0n) continue;

    const breakdown = computeCosts({
      amountIn: item.size.amountIn,
      usdcOut,
      premiumBps,
      l1DataFeeUsd,
      slippageBps,
      gasUsdc,
    });

    const spot1 = buyVenue.spotOutput(
      item.pair.buy.pool,
      item.market.quote.address,
      item.size.amountIn,
    );
    const spot2 = item.sellVenue.spotOutput(
      item.pair.sell.pool,
      item.market.base.address,
      item.baseOut,
    );
    const impact = Math.max(
      impactBps(spot1, item.baseOut),
      impactBps(spot2, usdcOut),
    );

    evaluations.push({
      marketId: item.market.id,
      buyPool: item.pair.buy.pool,
      sellPool: item.pair.sell.pool,
      sizeUsd: item.size.usd,
      amountIn: item.size.amountIn,
      baseOut: item.baseOut,
      usdcOut,
      ...breakdown,
      impactBps: impact,
      blockNumber,
    });
  }

  const bestByPair = new Map<string, PairResult>();
  for (const evaluation of evaluations) {
    const key = `${evaluation.marketId}:${addressKey(
      evaluation.buyPool.address,
    )}:${addressKey(evaluation.sellPool.address)}`;
    const current = bestByPair.get(key);
    if (!current || evaluation.netUsdc > current.netUsdc) {
      bestByPair.set(key, evaluation);
    }
  }

  const pairs = [...bestByPair.values()].sort((a, b) =>
    a.netUsdc === b.netUsdc ? 0 : a.netUsdc < b.netUsdc ? 1 : -1,
  );
  const minProfitUsdc = minProfitUsd > 0 ? usdToUsdc(minProfitUsd) : 0n;
  const candidates = pairs.filter(
    (pair) =>
      pair.netUsdc >= minProfitUsdc && pair.impactBps <= maxImpactBps,
  );

  return {
    blockNumber,
    blockTimestamp: Number(block.timestamp),
    ethPriceUsd,
    gasPriceWei,
    aavePremiumBps: premiumBps,
    markets,
    pools: poolMetrics,
    rankedPairs,
    pairs,
    candidates,
    best: pairs[0] ?? null,
    reason: pairs.length === 0 ? "no pair produced a quote" : undefined,
  };
}
