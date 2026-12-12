import type { PublicClient } from "viem";
import type { Call3 } from "../multicall.ts";
import type { Market, PoolRef } from "../types.ts";
import type { DecodeTask } from "../multicall.ts";

export interface Venue {
  readonly id: string;
  readonly name: string;
  readonly kind: "v2" | "v3";
  readonly pools: PoolRef[];

  discover(
    client: PublicClient,
    market: Market,
    blockNumber?: bigint,
  ): Promise<void>;

  /** Resets state and returns this venue's share of the next multicall. */
  stateTasks(): DecodeTask[];

  isReady(pool: PoolRef): boolean;

  /** Exact local quote. V3 returns 0n and must use `quoteCall`. */
  quoteLocal(pool: PoolRef, tokenIn: string, amountIn: bigint): bigint;

  /** On-chain quote calldata for V3; null for V2 (local math). */
  quoteCall(
    pool: PoolRef,
    tokenIn: string,
    tokenOut: string,
    amountIn: bigint,
  ): Call3 | null;

  decodeQuote(result: { success: boolean; returnData: `0x${string}` }): bigint;

  /** Spot output before fees, used only for price-impact measurement. */
  spotOutput(pool: PoolRef, tokenIn: string, amountIn: bigint): bigint;

  /** Spot USDC per base token, used to rank ordered pairs within a market. */
  spotPriceUsd(pool: PoolRef): number;

  /** Pool TVL in USD, valued from the pool's own spot price. */
  tvlUsd(pool: PoolRef): number;
}
