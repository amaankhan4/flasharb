import type { Address } from "viem";
import type { Market, Token } from "./types.ts";

export interface VenueConfigBase {
  id: string;
  name: string;
}

export interface V2VenueConfig extends VenueConfigBase {
  kind: "v2";
  factory: Address;
  /** Total swap fee in basis points. Uniswap V2 / Sushi / Camelot = 30. */
  feeBps: number;
}

export interface V3VenueConfig extends VenueConfigBase {
  kind: "v3";
  factory: Address;
  quoter: Address;
  /**
   * Quoter calldata flavour: "v1" flat args (Uniswap Quoter V1), or "v2"
   * struct params (SushiSwap V3 / PancakeSwap V3 QuoterV2-style).
   */
  quoterKind: "v1" | "v2";
  /** Fee tiers (hundredths of a bip) to probe via factory.getPool. */
  feeTiers: number[];
}

export type VenueConfig = V2VenueConfig | V3VenueConfig;

export const CHAIN_ID = 42161;

export const TOKENS = {
  USDC: {
    symbol: "USDC",
    address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    decimals: 6,
  },
  WETH: {
    symbol: "WETH",
    address: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
    decimals: 18,
  },
  GMX: {
    symbol: "GMX",
    address: "0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a",
    decimals: 18,
  },
  ARB: {
    symbol: "ARB",
    address: "0x912CE59144191C1204E64559FE8253a0e49E6548",
    decimals: 18,
  },
  WBTC: {
    symbol: "WBTC",
    address: "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f",
    decimals: 8,
  },
} as const satisfies Record<string, Token>;

/**
 * Markets scanned every block. All use native USDC as the quote and loan asset,
 * so the flash loan, cost accounting and USD sizing stay identical.
 *
 * WETH is the validated baseline. GMX is the only Tier B native with two
 * executable pools. ARB and WBTC were added after the Tier B screen showed thin
 * or dead pools (see docs/ADDRESSES.md). Every market needs at least two pools
 * above SCAN.minPoolTvlUsd to produce a cycle.
 */
export const MARKETS: Market[] = [
  { id: "WETH/USDC", base: TOKENS.WETH, quote: TOKENS.USDC, loan: TOKENS.USDC },
  { id: "GMX/USDC", base: TOKENS.GMX, quote: TOKENS.USDC, loan: TOKENS.USDC },
  { id: "ARB/USDC", base: TOKENS.ARB, quote: TOKENS.USDC, loan: TOKENS.USDC },
  { id: "WBTC/USDC", base: TOKENS.WBTC, quote: TOKENS.USDC, loan: TOKENS.USDC },
];

export const AAVE = {
  pool: "0x794a61358D6845594F94dc1DB02A252b5b4814aD" as Address,
  oracle: "0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7" as Address,
  premiumBpsFallback: 5,
};

export const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;

/** Verified routers used by the fork simulation (see docs/ADDRESSES.md). */
export const ROUTERS: Record<string, Address> = {
  "uniswap-v3": "0xE592427A0AEce92De3Edee1F18E0157C05861564",
  "uniswap-v2": "0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24",
  "sushi-v2": "0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506",
  "camelot-v2": "0xc873fEcbd354f5A56E00E710B90EF4201db2448d",
  "pancake-v3": "0x1b81D678ffb9C0263b24A97847620C99d213eB14",
  // sushi-v3: no dedicated SwapRouter in Sushi's clAMM deployment table
  // (routing goes through their aggregator); fork sim needs it before a
  // sushi-v3 route can be executed. Scanner quoting works without it.
};

export const VENUES: VenueConfig[] = [
  {
    id: "uniswap-v3",
    name: "Uniswap V3",
    kind: "v3",
    factory: "0x1F98431c8aD98523631AE4a59f267346ea31F984",
    quoter: "0xb27308f9F90D607463bb33eA1BeBb41C27CE5AB6",
    quoterKind: "v1",
    feeTiers: [100, 500, 3000, 10000],
  },
  {
    id: "sushi-v3",
    name: "SushiSwap V3",
    kind: "v3",
    factory: "0x1af415a1eba07a4986a52b6f2e7de7003d82231e",
    quoter: "0x0524e833ccd057e4d7a296e3aaab9f7675964ce1",
    quoterKind: "v2",
    feeTiers: [100, 500, 2500, 3000, 10000],
  },
  {
    id: "pancake-v3",
    name: "PancakeSwap V3",
    kind: "v3",
    factory: "0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865",
    quoter: "0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997",
    quoterKind: "v2",
    feeTiers: [100, 500, 2500, 3000, 10000],
  },
  {
    id: "uniswap-v2",
    name: "Uniswap V2",
    kind: "v2",
    factory: "0xf1D7CC64Fb4452F05c498126312eBE29f30Fbcf9",
    feeBps: 30,
  },
  {
    id: "sushi-v2",
    name: "SushiSwap V2",
    kind: "v2",
    factory: "0xc35DADB65012eC5796536bD9864eD8773aBc74C4",
    feeBps: 30,
  },
  {
    id: "camelot-v2",
    name: "Camelot V2",
    kind: "v2",
    factory: "0x6EcCab422D763aC031210895C81787E87B43A652",
    feeBps: 30,
  },
];

export const COSTS = {
  /** Conservative estimate until the executor can be gas-estimated (M3). */
  gasUnits: 350_000n,
  /** Arbitrum L1 calldata component, USD. Configurable safety buffer. */
  l1DataFeeUsd: 0.01,
  /** Safety margin on the sell leg. */
  slippageBps: 10n,
  /** Reject candidates whose quoted price impact exceeds this. */
  maxImpactBps: 300,
};

export const SCAN = {
  sizesUsd: [10, 25, 50, 100, 200, 400],
  /** Exact-quote this many top spot-spread pairs per market. */
  topPairs: 4,
  /** Ignore pools below this TVL (USD). Prevents stale/thin pools faking cycles. */
  minPoolTvlUsd: 10_000,
  /** Minimum net profit to flag a candidate (USD). */
  minProfitUsd: 0.01,
  pollIntervalMs: 2_000,
};

export function getRpcUrl(): string {
  const url = process.env.ARBITRUM_RPC_URL;
  if (!url) {
    throw new Error(
      "Missing ARBITRUM_RPC_URL. Copy .env.example to .env and set it.",
    );
  }
  return url;
}
