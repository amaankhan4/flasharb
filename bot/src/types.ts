import type { Address } from "viem";

export interface Token {
  symbol: string;
  address: Address;
  decimals: number;
}

/** A tradable pair. `base` is the volatile asset, `quote` is the USD asset. */
export interface Market {
  id: string;
  base: Token;
  quote: Token;
  /** Asset borrowed from Aave and repaid at the end of the cycle. */
  loan: Token;
}

export interface PoolRef {
  venueId: string;
  venueName: string;
  kind: "v2" | "v3";
  address: Address;
  token0: Address;
  token1: Address;
  /** Total swap fee in basis points (30 = 0.30%). */
  feeBps: number;
  /** Uniswap V3 fee tier in hundredths of a bip (500 = 0.05%). */
  feeTier?: number;
  /** Human label, e.g. "Uniswap V3 0.05%". */
  label: string;
}

export interface PoolMetrics {
  pool: PoolRef;
  tvlUsd: number;
  /** Spot USDC per WETH derived from reserves / sqrtPriceX96. */
  spotWethPriceUsd: number;
  ready: boolean;
}

export interface RankedPair {
  buy: PoolMetrics;
  sell: PoolMetrics;
  /** Raw spot spread in bps. Positive means WETH is cheaper on `buy`. */
  spreadBps: number;
  /** Spot spread minus both pools' swap fees; the prefilter ranking key. */
  edgeBps: number;
}

export interface PairResult {
  buyPool: PoolRef;
  sellPool: PoolRef;
  sizeUsd: number;
  amountIn: bigint;
  wethOut: bigint;
  usdcOut: bigint;
  grossUsdc: bigint;
  premiumUsdc: bigint;
  gasUsdc: bigint;
  l1FeeUsdc: bigint;
  slippageUsdc: bigint;
  costsUsdc: bigint;
  netUsdc: bigint;
  impactBps: number;
  blockNumber: bigint;
}

export interface ScanResult {
  blockNumber: bigint;
  blockTimestamp: number;
  ethPriceUsd: number;
  gasPriceWei: bigint;
  aavePremiumBps: number;
  pools: PoolMetrics[];
  rankedPairs: RankedPair[];
  pairs: PairResult[];
  candidates: PairResult[];
  best: PairResult | null;
  reason?: string;
}
