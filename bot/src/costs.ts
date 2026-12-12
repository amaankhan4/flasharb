import { applyBps } from "./math.ts";

export interface CostParams {
  amountIn: bigint;
  usdcOut: bigint;
  premiumBps: number;
  l1DataFeeUsd: number;
  slippageBps: bigint;
  gasUsdc: bigint;
}

export interface CostBreakdown {
  grossUsdc: bigint;
  premiumUsdc: bigint;
  gasUsdc: bigint;
  l1FeeUsdc: bigint;
  slippageUsdc: bigint;
  costsUsdc: bigint;
  netUsdc: bigint;
}

/**
 * gross = USDC out - USDC in (DEX fees are already embedded in the quotes).
 * net   = gross - Aave premium - gas - L1 data fee - slippage safety buffer.
 */
export function computeCosts(params: CostParams): CostBreakdown {
  const grossUsdc = params.usdcOut - params.amountIn;
  const premiumUsdc =
    (params.amountIn * BigInt(params.premiumBps)) / 10_000n;
  const l1FeeUsdc = BigInt(Math.round(params.l1DataFeeUsd * 1e6));
  const slippageUsdc = applyBps(params.usdcOut, params.slippageBps);
  const costsUsdc =
    premiumUsdc + params.gasUsdc + l1FeeUsdc + slippageUsdc;
  return {
    grossUsdc,
    premiumUsdc,
    gasUsdc: params.gasUsdc,
    l1FeeUsdc,
    slippageUsdc,
    costsUsdc,
    netUsdc: grossUsdc - costsUsdc,
  };
}
