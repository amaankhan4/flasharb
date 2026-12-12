import {
  decodeAbiParameters,
  encodeFunctionData,
  getAddress,
  type PublicClient,
} from "viem";
import { v2FactoryAbi, v2PairAbi } from "../abis.ts";
import type { V2VenueConfig } from "../config.ts";
import { call3, sameAddress, addressKey } from "../multicall.ts";
import type { DecodeTask } from "../multicall.ts";
import {
  getAmountOut,
  quotePerBaseFromReserves,
  spotOutput,
} from "../math.ts";
import type { Market, PoolRef } from "../types.ts";
import type { Venue } from "./types.ts";

interface V2State {
  ready: boolean;
  reserve0: bigint;
  reserve1: bigint;
}

export class V2Venue implements Venue {
  readonly id: string;
  readonly name: string;
  readonly kind = "v2" as const;
  readonly pools: PoolRef[] = [];
  private readonly state = new Map<string, V2State>();

  constructor(
    private readonly config: V2VenueConfig,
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
    const pair = await client.readContract({
      address: this.config.factory,
      abi: v2FactoryAbi,
      functionName: "getPair",
      args: [market.base.address, market.quote.address],
      blockNumber,
    });
    if (pair === "0x0000000000000000000000000000000000000000") return;

    const [token0, token1] = await Promise.all([
      client.readContract({
        address: pair,
        abi: v2PairAbi,
        functionName: "token0",
        blockNumber,
      }),
      client.readContract({
        address: pair,
        abi: v2PairAbi,
        functionName: "token1",
        blockNumber,
      }),
    ]);

    const hasBase =
      sameAddress(token0, market.base.address) ||
      sameAddress(token1, market.base.address);
    const hasQuote =
      sameAddress(token0, market.quote.address) ||
      sameAddress(token1, market.quote.address);
    if (!hasBase || !hasQuote) return;

    this.pools.push({
      marketId: market.id,
      venueId: this.id,
      venueName: this.name,
      kind: "v2",
      address: getAddress(pair),
      token0: getAddress(token0),
      token1: getAddress(token1),
      baseSymbol: market.base.symbol,
      baseDecimals: market.base.decimals,
      feeBps: this.config.feeBps,
      label: this.name,
    });
  }

  stateTasks(): DecodeTask[] {
    for (const pool of this.pools) {
      this.state.set(addressKey(pool.address), {
        ready: false,
        reserve0: 0n,
        reserve1: 0n,
      });
    }

    return this.pools.map((pool) => ({
      call: call3(
        pool.address,
        encodeFunctionData({ abi: v2PairAbi, functionName: "getReserves" }),
      ),
      decode: (result) => {
        const state = this.state.get(addressKey(pool.address));
        if (!state || !result.success) return;
        const [reserve0, reserve1] = decodeAbiParameters(
          [{ type: "uint112" }, { type: "uint112" }, { type: "uint32" }],
          result.returnData,
        );
        state.reserve0 = reserve0;
        state.reserve1 = reserve1;
        state.ready = true;
      },
    }));
  }

  isReady(pool: PoolRef): boolean {
    return this.state.get(addressKey(pool.address))?.ready ?? false;
  }

  quoteLocal(pool: PoolRef, tokenIn: string, amountIn: bigint): bigint {
    const state = this.state.get(addressKey(pool.address));
    if (!state?.ready) return 0n;
    const inIsToken0 = sameAddress(tokenIn, pool.token0);
    const reserveIn = inIsToken0 ? state.reserve0 : state.reserve1;
    const reserveOut = inIsToken0 ? state.reserve1 : state.reserve0;
    return getAmountOut(amountIn, reserveIn, reserveOut, pool.feeBps);
  }

  quoteCall(): null {
    return null;
  }

  decodeQuote(): bigint {
    throw new Error(`${this.name} quotes locally; decodeQuote is not used`);
  }

  spotOutput(pool: PoolRef, tokenIn: string, amountIn: bigint): bigint {
    const state = this.state.get(addressKey(pool.address));
    if (!state?.ready) return 0n;
    const inIsToken0 = sameAddress(tokenIn, pool.token0);
    const reserveIn = inIsToken0 ? state.reserve0 : state.reserve1;
    const reserveOut = inIsToken0 ? state.reserve1 : state.reserve0;
    return spotOutput(amountIn, reserveIn, reserveOut);
  }

  spotPriceUsd(pool: PoolRef): number {
    const state = this.state.get(addressKey(pool.address));
    if (!state?.ready) return 0;
    const baseIsToken0 = sameAddress(pool.token0, this.market.base.address);
    const reserveBase = baseIsToken0 ? state.reserve0 : state.reserve1;
    const reserveQuote = baseIsToken0 ? state.reserve1 : state.reserve0;
    return quotePerBaseFromReserves(
      reserveBase,
      reserveQuote,
      this.market.base.decimals,
      this.market.quote.decimals,
    );
  }

  tvlUsd(pool: PoolRef): number {
    const state = this.state.get(addressKey(pool.address));
    if (!state?.ready) return 0;
    const baseIsToken0 = sameAddress(pool.token0, this.market.base.address);
    const reserveQuote = baseIsToken0 ? state.reserve1 : state.reserve0;
    return (2 * Number(reserveQuote)) / 10 ** this.market.quote.decimals;
  }
}
