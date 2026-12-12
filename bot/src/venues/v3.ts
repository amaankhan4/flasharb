import {
  decodeAbiParameters,
  encodeFunctionData,
  getAddress,
  type PublicClient,
} from "viem";
import {
  erc20Abi,
  quoterV1Abi,
  quoterV2Abi,
  v3FactoryAbi,
  v3PoolAbi,
} from "../abis.ts";
import type { V3VenueConfig } from "../config.ts";
import { addressKey, call3, sameAddress } from "../multicall.ts";
import type { Call3, DecodeTask } from "../multicall.ts";
import { quotePerBaseFromSqrtPrice } from "../math.ts";
import type { Market, PoolRef } from "../types.ts";
import type { Venue } from "./types.ts";

interface V3State {
  ready: boolean;
  slot0Ok: boolean;
  liquidityOk: boolean;
  balance0Ok: boolean;
  balance1Ok: boolean;
  sqrtPriceX96: bigint;
  tick: number;
  liquidity: bigint;
  balance0: bigint;
  balance1: bigint;
}

function feeLabel(feeTier: number): string {
  return `${feeTier / 10_000}%`;
}

export class V3Venue implements Venue {
  readonly id: string;
  readonly name: string;
  readonly kind = "v3" as const;
  readonly pools: PoolRef[] = [];
  private readonly state = new Map<string, V3State>();

  constructor(
    private readonly config: V3VenueConfig,
    private readonly market: Market,
  ) {
    this.id = config.id;
    this.name = config.name;
  }

  async discover(
    client: PublicClient,
    market: Market,
    blockNumber?: bigint,
  ): Promise<void> {
    const addresses = await Promise.all(
      this.config.feeTiers.map((feeTier) =>
        client.readContract({
          address: this.config.factory,
          abi: v3FactoryAbi,
          functionName: "getPool",
          args: [market.base.address, market.quote.address, feeTier],
          blockNumber,
        }),
      ),
    );

    const existing = addresses
      .map((address, index) => ({ address, feeTier: this.config.feeTiers[index] }))
      .filter(
        ({ address }) => address !== "0x0000000000000000000000000000000000000000",
      );

    const details = await Promise.all(
      existing.map(async ({ address, feeTier }) => {
        const [token0, token1, actualFee] = await Promise.all([
          client.readContract({
            address,
            abi: v3PoolAbi,
            functionName: "token0",
            blockNumber,
          }),
          client.readContract({
            address,
            abi: v3PoolAbi,
            functionName: "token1",
            blockNumber,
          }),
          client.readContract({
            address,
            abi: v3PoolAbi,
            functionName: "fee",
            blockNumber,
          }),
        ]);
        return { address, feeTier, token0, token1, actualFee };
      }),
    );

    for (const pool of details) {
      const hasBase =
        sameAddress(pool.token0, market.base.address) ||
        sameAddress(pool.token1, market.base.address);
      const hasQuote =
        sameAddress(pool.token0, market.quote.address) ||
        sameAddress(pool.token1, market.quote.address);
      if (!hasBase || !hasQuote) continue;

      const feeTier = Number(pool.actualFee);
      this.pools.push({
        marketId: market.id,
        venueId: this.id,
        venueName: this.name,
        kind: "v3",
        address: getAddress(pool.address),
        token0: getAddress(pool.token0),
        token1: getAddress(pool.token1),
        baseSymbol: market.base.symbol,
        baseDecimals: market.base.decimals,
        feeBps: Math.round(feeTier / 100),
        feeTier,
        label: `${this.name} ${feeLabel(feeTier)}`,
      });
    }
  }

  stateTasks(): DecodeTask[] {
    for (const pool of this.pools) {
      this.state.set(addressKey(pool.address), {
        ready: false,
        slot0Ok: false,
        liquidityOk: false,
        balance0Ok: false,
        balance1Ok: false,
        sqrtPriceX96: 0n,
        tick: 0,
        liquidity: 0n,
        balance0: 0n,
        balance1: 0n,
      });
    }

    const tasks: DecodeTask[] = [];
    for (const pool of this.pools) {
      const state = this.state.get(addressKey(pool.address))!;
      const updateReady = () => {
        // Zero-liquidity pools can carry an extreme/garbage sqrtPriceX96; the
        // resulting spot/TVL would fake cycles. Never mark them ready.
        state.ready =
          state.slot0Ok &&
          state.liquidityOk &&
          state.balance0Ok &&
          state.balance1Ok &&
          state.liquidity > 0n;
      };

      tasks.push({
        call: call3(
          pool.address,
          encodeFunctionData({ abi: v3PoolAbi, functionName: "slot0" }),
        ),
        decode: (result) => {
          if (!result.success) return;
          const [sqrtPriceX96, tick] = decodeAbiParameters(
            [
              { type: "uint160" },
              { type: "int24" },
              { type: "uint16" },
              { type: "uint16" },
              { type: "uint16" },
              { type: "uint8" },
              { type: "bool" },
            ],
            result.returnData,
          );
          state.sqrtPriceX96 = sqrtPriceX96;
          state.tick = tick;
          state.slot0Ok = true;
          updateReady();
        },
      });

      tasks.push({
        call: call3(
          pool.address,
          encodeFunctionData({ abi: v3PoolAbi, functionName: "liquidity" }),
        ),
        decode: (result) => {
          if (!result.success) return;
          const [liquidity] = decodeAbiParameters(
            [{ type: "uint128" }],
            result.returnData,
          );
          state.liquidity = liquidity;
          state.liquidityOk = true;
          updateReady();
        },
      });

      tasks.push({
        call: call3(
          pool.token0,
          encodeFunctionData({
            abi: erc20Abi,
            functionName: "balanceOf",
            args: [pool.address],
          }),
        ),
        decode: (result) => {
          if (!result.success) return;
          const [balance] = decodeAbiParameters(
            [{ type: "uint256" }],
            result.returnData,
          );
          state.balance0 = balance;
          state.balance0Ok = true;
          updateReady();
        },
      });

      tasks.push({
        call: call3(
          pool.token1,
          encodeFunctionData({
            abi: erc20Abi,
            functionName: "balanceOf",
            args: [pool.address],
          }),
        ),
        decode: (result) => {
          if (!result.success) return;
          const [balance] = decodeAbiParameters(
            [{ type: "uint256" }],
            result.returnData,
          );
          state.balance1 = balance;
          state.balance1Ok = true;
          updateReady();
        },
      });
    }
    return tasks;
  }

  isReady(pool: PoolRef): boolean {
    return this.state.get(addressKey(pool.address))?.ready ?? false;
  }

  quoteLocal(): bigint {
    throw new Error(`${this.name} requires an on-chain quoter`);
  }

  quoteCall(
    pool: PoolRef,
    tokenIn: string,
    tokenOut: string,
    amountIn: bigint,
  ): Call3 | null {
    if (!this.isReady(pool) || pool.feeTier === undefined) return null;
    const data =
      this.config.quoterKind === "v2"
        ? encodeFunctionData({
            abi: quoterV2Abi,
            functionName: "quoteExactInputSingle",
            args: [
              {
                tokenIn: tokenIn as `0x${string}`,
                tokenOut: tokenOut as `0x${string}`,
                amountIn,
                fee: pool.feeTier,
                sqrtPriceLimitX96: 0n,
              },
            ],
          })
        : encodeFunctionData({
            abi: quoterV1Abi,
            functionName: "quoteExactInputSingle",
            args: [
              tokenIn as `0x${string}`,
              tokenOut as `0x${string}`,
              pool.feeTier,
              amountIn,
              0n,
            ],
          });
    return call3(this.config.quoter, data);
  }

  decodeQuote(result: { success: boolean; returnData: `0x${string}` }): bigint {
    // V1 quoters return one uint256; V2-style quoters return
    // (amountOut, sqrtPriceX96After, ticksCrossed, gasEstimate). Either way
    // amountOut is the first word. Short data means the quote reverted.
    if (result.returnData.length < 66) {
      throw new Error(`unexpected quoter return data (${result.returnData.length} chars)`);
    }
    return decodeAbiParameters(
      [{ type: "uint256" }],
      result.returnData.slice(0, 66) as `0x${string}`,
    )[0];
  }

  spotOutput(pool: PoolRef, tokenIn: string, amountIn: bigint): bigint {
    const state = this.state.get(addressKey(pool.address));
    if (!state?.ready || state.sqrtPriceX96 === 0n) return 0n;
    const priceX192 = state.sqrtPriceX96 * state.sqrtPriceX96;
    return sameAddress(tokenIn, pool.token0)
      ? (amountIn * priceX192) / (1n << 192n)
      : (amountIn * (1n << 192n)) / priceX192;
  }

  spotPriceUsd(pool: PoolRef): number {
    const state = this.state.get(addressKey(pool.address));
    if (!state?.ready || state.liquidity === 0n) return 0;
    return quotePerBaseFromSqrtPrice(
      state.sqrtPriceX96,
      sameAddress(pool.token0, this.market.base.address),
      this.market.base.decimals,
      this.market.quote.decimals,
    );
  }

  tvlUsd(pool: PoolRef): number {
    const state = this.state.get(addressKey(pool.address));
    if (!state?.ready) return 0;
    const baseIsToken0 = sameAddress(pool.token0, this.market.base.address);
    const baseBalance = baseIsToken0 ? state.balance0 : state.balance1;
    const quoteBalance = baseIsToken0 ? state.balance1 : state.balance0;
    const spotPrice = this.spotPriceUsd(pool);
    return (
      Number(quoteBalance) / 10 ** this.market.quote.decimals +
      (Number(baseBalance) / 10 ** this.market.base.decimals) * spotPrice
    );
  }
}
