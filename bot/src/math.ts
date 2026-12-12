import { parseUnits } from "viem";

export const BPS = 10_000n;

/** Uniswap V2 constant-product output with an integer fee in bps. */
export function getAmountOut(
  amountIn: bigint,
  reserveIn: bigint,
  reserveOut: bigint,
  feeBps: number,
): bigint {
  if (amountIn <= 0n || reserveIn <= 0n || reserveOut <= 0n) return 0n;
  if (feeBps < 0 || feeBps >= 10_000) throw new Error(`invalid feeBps ${feeBps}`);
  const feeFactor = BPS - BigInt(feeBps);
  const amountInWithFee = amountIn * feeFactor;
  return (amountInWithFee * reserveOut) / (reserveIn * BPS + amountInWithFee);
}

/** Output at the current spot price, before fees and price impact. */
export function spotOutput(
  amountIn: bigint,
  reserveIn: bigint,
  reserveOut: bigint,
): bigint {
  if (amountIn <= 0n || reserveIn <= 0n) return 0n;
  return (amountIn * reserveOut) / reserveIn;
}

/** Difference between spot and quoted output, in bps of spot. */
export function impactBps(spotOut: bigint, actualOut: bigint): number {
  if (spotOut <= 0n) return 0;
  if (actualOut >= spotOut) return 0;
  return Number(((spotOut - actualOut) * BPS) / spotOut);
}

export function applyBps(amount: bigint, bps: bigint): bigint {
  return (amount * bps) / BPS;
}

/** USD (6-decimal precision) to USDC base units. */
export function usdToUsdc(usd: number): bigint {
  if (!Number.isFinite(usd) || usd < 0) throw new Error(`invalid USD amount ${usd}`);
  return parseUnits(usd.toFixed(6), 6);
}

/**
 * Gas cost in USDC base units.
 * gasCostWei = gasUnits * gasPriceWei; USD = gasCostWei / 1e18 * ethPrice.
 * ethPriceE8 has 8 decimals, so the final /1e20 converts to 6-decimal USDC.
 */
export function gasCostUsdc(
  gasUnits: bigint,
  gasPriceWei: bigint,
  ethPriceE8: bigint,
): bigint {
  if (gasUnits <= 0n || gasPriceWei <= 0n || ethPriceE8 <= 0n) return 0n;
  return (gasUnits * gasPriceWei * ethPriceE8) / 10n ** 20n;
}

/**
 * USDC per WETH from V2 reserves, scaled to 1e6 for ranking.
 * reserveWeth/reserveUsdc are raw token units (18/6 decimals).
 */
export function usdcPerWethFromReserves(
  reserveWeth: bigint,
  reserveUsdc: bigint,
): number {
  if (reserveWeth <= 0n || reserveUsdc <= 0n) return 0;
  return Number((reserveUsdc * 10n ** 18n) / reserveWeth) / 1e6;
}

/** USDC per WETH from a Uniswap V3 sqrtPriceX96. */
export function usdcPerWethFromSqrtPrice(
  sqrtPriceX96: bigint,
  wethIsToken0: boolean,
): number {
  if (sqrtPriceX96 <= 0n) return 0;
  const q192 = 2n ** 192n;
  const priceX192 = sqrtPriceX96 * sqrtPriceX96;
  const scale = 10n ** 6n;
  const priceE6 = wethIsToken0
    ? (priceX192 * 10n ** 12n * scale) / q192
    : (10n ** 12n * q192 * scale) / priceX192;
  return Number(priceE6) / Number(scale);
}
