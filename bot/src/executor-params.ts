import {
  decodeAbiParameters,
  encodeAbiParameters,
  type Address,
  type Hex,
} from "viem";
import { MARKETS, ROUTERS } from "./config.ts";
import type { PairResult } from "./types.ts";

/**
 * Mirrors `StrategyParams` in contracts/FlashArbExecutor.sol. Field order is
 * the wire format — keep in sync with the struct definition.
 */
export interface StrategyParams {
  baseToken: Address;
  buyRouter: Address;
  buyFee: number;
  buyIsV3: boolean;
  sellRouter: Address;
  sellFee: number;
  sellIsV3: boolean;
  /** Required profit in loan-asset base units (USDC: 6 decimals). */
  minProfit: bigint;
  /** Unix seconds; 0n means no deadline. */
  deadline: bigint;
}

export const STRATEGY_PARAMS_TYPE = {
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

export function encodeStrategyParams(params: StrategyParams): Hex {
  return encodeAbiParameters([STRATEGY_PARAMS_TYPE], [
    {
      baseToken: params.baseToken,
      buyRouter: params.buyRouter,
      buyFee: params.buyFee,
      buyIsV3: params.buyIsV3,
      sellRouter: params.sellRouter,
      sellFee: params.sellFee,
      sellIsV3: params.sellIsV3,
      minProfit: params.minProfit,
      deadline: params.deadline,
    },
  ]);
}

export function decodeStrategyParams(data: Hex): StrategyParams {
  const [p] = decodeAbiParameters([STRATEGY_PARAMS_TYPE], data);
  return p as unknown as StrategyParams;
}

export interface BuildParamsOptions {
  /** Minimum profit (loan-asset base units) the executor must retain. */
  minProfit: bigint;
  /** Unix seconds deadline; 0n = none. */
  deadline?: bigint;
}

/**
 * Build executor params for a scanner pair. The executor reverts unless the
 * cycle nets at least `minProfit` after the Aave premium, so a stale quote
 * can never execute at a loss — it fails atomically (gas only).
 */
export function buildStrategyParams(
  pair: PairResult,
  options: BuildParamsOptions,
): StrategyParams {
  const market = MARKETS.find((candidate) => candidate.id === pair.marketId);
  if (!market) throw new Error(`unknown market ${pair.marketId}`);

  const buyRouter = ROUTERS[pair.buyPool.venueId];
  if (!buyRouter) {
    throw new Error(
      `no router configured for venue ${pair.buyPool.venueId} (fork/executor routing unavailable)`,
    );
  }
  const sellRouter = ROUTERS[pair.sellPool.venueId];
  if (!sellRouter) {
    throw new Error(
      `no router configured for venue ${pair.sellPool.venueId} (fork/executor routing unavailable)`,
    );
  }

  return {
    baseToken: market.base.address,
    buyRouter,
    buyFee: pair.buyPool.feeTier ?? 0,
    buyIsV3: pair.buyPool.kind === "v3",
    sellRouter,
    sellFee: pair.sellPool.feeTier ?? 0,
    sellIsV3: pair.sellPool.kind === "v3",
    minProfit: options.minProfit,
    deadline: options.deadline ?? 0n,
  };
}
