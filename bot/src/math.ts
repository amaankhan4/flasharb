import { parseUnits } from "viem";

export const BPS = 10_000n;

const PRICE_SCALE = 10n ** 18n;
const Q192 = 1n << 192n;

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
 * Quote (USDC) per base token from V2 reserves, decimal-generic.
 * Both reserves are raw token units.
 */
export function quotePerBaseFromReserves(
  reserveBase: bigint,
  reserveQuote: bigint,
  baseDecimals: number,
  quoteDecimals: number,
): number {
  if (reserveBase <= 0n || reserveQuote <= 0n) return 0;
  const numerator =
    reserveQuote * 10n ** BigInt(baseDecimals) * PRICE_SCALE;
  const denominator = reserveBase * 10n ** BigInt(quoteDecimals);
  return Number(numerator / denominator) / Number(PRICE_SCALE);
}

/**
 * Quote (USDC) per base token from a Uniswap V3 sqrtPriceX96, decimal-generic.
 * `sqrtPriceX96` encodes token1/token0 in raw units.
 */
export function quotePerBaseFromSqrtPrice(
  sqrtPriceX96: bigint,
  baseIsToken0: boolean,
  baseDecimals: number,
  quoteDecimals: number,
): number {
  if (sqrtPriceX96 <= 0n) return 0;
  const priceX192 = sqrtPriceX96 * sqrtPriceX96;
  const baseScale = 10n ** BigInt(baseDecimals);
  const quoteScale = 10n ** BigInt(quoteDecimals);
  const numerator = baseIsToken0
    ? priceX192 * baseScale * PRICE_SCALE
    : Q192 * baseScale * PRICE_SCALE;
  const denominator = baseIsToken0
    ? Q192 * quoteScale
    : priceX192 * quoteScale;
  return Number(numerator / denominator) / Number(PRICE_SCALE);
}
