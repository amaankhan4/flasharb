import { formatUnits } from "viem";
import { shortAddress } from "./multicall.ts";
import type { PairResult, PoolMetrics, ScanResult } from "./types.ts";

export function formatUsdc(value: bigint, digits = 4): string {
  const sign = value < 0n ? "-" : "";
  const absolute = value < 0n ? -value : value;
  const [whole, fraction = ""] = formatUnits(absolute, 6).split(".");
  if (digits === 0) return `${sign}$${whole}`;
  return `${sign}$${whole}.${fraction.slice(0, digits).padEnd(digits, "0")}`;
}

export function formatNumber(value: number, digits = 2): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatTimestamp(timestamp: number): string {
  return new Date(timestamp * 1_000).toISOString().replace(".000Z", "Z");
}

export function formatBps(bps: number, digits = 1): string {
  return `${bps.toFixed(digits)} bps`;
}

/** Minimal dependency-free fixed-width table. */
export function table(headers: string[], rows: string[][]): string {
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => (row[index] ?? "").length)),
  );
  const line = (cells: string[]) =>
    cells
      .map((cell, index) => cell.padEnd(widths[index]))
      .join("  ")
      .trimEnd();
  return [line(headers), widths.map((width) => "-".repeat(width)).join("  "), ...rows.map(line)].join(
    "\n",
  );
}

function poolRow(pool: PoolMetrics): string[] {
  return [
    pool.pool.marketId,
    pool.pool.label,
    shortAddress(pool.pool.address),
    `$${formatNumber(pool.tvlUsd, 0)}`,
    pool.spotPriceUsd > 0
      ? `$${formatNumber(pool.spotPriceUsd, 4)}`
      : "—",
    pool.ready ? "yes" : "no",
  ];
}

function pairRow(pair: PairResult): string[] {
  return [
    pair.marketId,
    pair.buyPool.label,
    pair.sellPool.label,
    formatUsdc(pair.amountIn, 0),
    formatUsdc(pair.grossUsdc),
    formatUsdc(pair.costsUsdc),
    formatUsdc(pair.netUsdc),
    `${Math.round(pair.impactBps)} bps`,
  ];
}

export function printScanResult(result: ScanResult): void {
  console.log(
    `Block ${result.blockNumber} (${formatTimestamp(result.blockTimestamp)})  ` +
      `ETH $${formatNumber(result.ethPriceUsd, 2)}  ` +
      `gas ${formatNumber(Number(result.gasPriceWei) / 1e9, 4)} gwei  ` +
      `Aave ${result.aavePremiumBps} bps`,
  );

  console.log("\nPools");
  console.log(
    table(
      ["MARKET", "POOL", "ADDRESS", "TVL", "SPOT $", "READY"],
      result.pools.map(poolRow),
    ),
  );

  if (result.rankedPairs.length > 0) {
    console.log("\nTop pairs after fees per market (prefilter for exact quotes)");
    console.log(
      table(
        ["MARKET", "BUY", "SELL", "SPREAD", "EDGE"],
        result.rankedPairs
          .slice(0, 12)
          .map((pair) => [
            pair.buy.pool.marketId,
            pair.buy.pool.label,
            pair.sell.pool.label,
            formatBps(pair.spreadBps),
            formatBps(pair.edgeBps),
          ]),
      ),
    );
  }

  console.log("\nBest size per ordered pair (exact quotes, all costs)");
  if (result.pairs.length === 0) {
    console.log(result.reason ?? "no quoteable pairs");
    return;
  }
  console.log(
    table(
      ["MARKET", "BUY", "SELL", "SIZE", "GROSS", "COSTS", "NET", "IMPACT"],
      result.pairs.map(pairRow),
    ),
  );

  const best = result.best;
  if (best) {
    const baseAmount = formatUnits(best.baseOut, best.buyPool.baseDecimals);
    console.log("\nBest pair detail");
    console.log(
      table(
        ["ITEM", "VALUE"],
        [
          ["market", best.marketId],
          ["buy", `${best.buyPool.label} (${shortAddress(best.buyPool.address)})`],
          ["sell", `${best.sellPool.label} (${shortAddress(best.sellPool.address)})`],
          ["size", formatUsdc(best.amountIn, 6)],
          [
            `${best.buyPool.baseSymbol} out (buy)`,
            `${baseAmount} ${best.buyPool.baseSymbol}`,
          ],
          ["USDC out (sell)", `${formatUnits(best.usdcOut, 6)} USDC`],
          ["gross", formatUsdc(best.grossUsdc, 6)],
          ["Aave premium", formatUsdc(-best.premiumUsdc, 6)],
          ["gas (est.)", formatUsdc(-best.gasUsdc, 6)],
          ["L1 data fee", formatUsdc(-best.l1FeeUsdc, 6)],
          ["slippage buffer", formatUsdc(-best.slippageUsdc, 6)],
          ["total costs", formatUsdc(-best.costsUsdc, 6)],
          ["net", formatUsdc(best.netUsdc, 6)],
          ["impact", formatBps(best.impactBps)],
          [
            "verdict",
            result.candidates.length > 0 ? "CANDIDATE" : "below threshold",
          ],
        ],
      ),
    );
  }

  console.log(
    `\n${result.candidates.length} candidate(s) above min profit and impact limits.`,
  );
}

export function printScanLine(result: ScanResult): void {
  if (!result.best) {
    console.log(
      `[${formatTimestamp(result.blockTimestamp)}] block ${result.blockNumber}  ` +
        `no quoteable pair (${result.reason ?? "unknown"})`,
    );
    return;
  }
  const best = result.best;
  console.log(
    `[${formatTimestamp(result.blockTimestamp)}] block ${result.blockNumber}  ` +
      `${best.marketId} ${best.buyPool.label} -> ${best.sellPool.label} @ ${formatUsdc(best.amountIn, 0)}  ` +
      `net ${formatUsdc(best.netUsdc)}  ` +
      `${result.candidates.length} candidate(s)`,
  );
}

export function toJson(value: unknown): string {
  return JSON.stringify(
    value,
    (_key, item) => (typeof item === "bigint" ? item.toString() : item),
    2,
  );
}
