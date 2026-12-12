#!/usr/bin/env node
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { createPublicClient, http, type PublicClient } from "viem";
import { CHAIN_ID, MARKETS, SCAN, getRpcUrl } from "./config.ts";
import {
  formatUsdc,
  printScanLine,
  printScanResult,
  toJson,
} from "./format.ts";
import { scan, type ScanOptions } from "./scanner.ts";
import type { Market, ScanResult } from "./types.ts";
import { createVenues } from "./venues/registry.ts";
import type { Venue } from "./venues/types.ts";

const HELP = `FlashArb M2.5 scanner — read-only Arbitrum One spread scanner

Usage:
  npm run scan -- [options]

Options:
  --watch               keep scanning the latest block (Ctrl+C to stop)
  --once                one scan (default)
  --block <number>      scan a specific historical block
  --blocks <n>          sample the last n blocks (default step 1)
  --step <n>            block step for --blocks (default 1)
  --sizes <list>        comma-separated USD sizes (default ${SCAN.sizesUsd.join(",")})
  --top <n>             exact-quote this many top spot pairs per market (default ${SCAN.topPairs})
  --min-profit <usd>    candidate threshold (default ${SCAN.minProfitUsd})
  --max-impact <bps>    reject candidates above this price impact (default 300)
  --interval <ms>       watch poll interval (default ${SCAN.pollIntervalMs})
  --json                machine-readable output
  -h, --help            show this help

Markets:
  ${MARKETS.map((market) => market.id).join(", ")} (loan/quote asset: USDC)

Examples:
  npm run scan
  npm run scan -- --watch
  npm run scan -- --blocks 200 --step 10
  npm run scan -- --block 532500000 --json
`;

function fail(message: string): never {
  throw new Error(message);
}

function positiveInt(value: string | undefined, fallback: number, label: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) fail(`${label} must be a positive integer`);
  return parsed;
}

function nonNegative(value: string | undefined, fallback: number, label: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) fail(`${label} must be a non-negative number`);
  return parsed;
}

function parseSizes(value: string | undefined): number[] | undefined {
  if (value === undefined) return undefined;
  const sizes = value.split(",").map((part) => Number(part.trim()));
  if (sizes.length === 0 || sizes.some((size) => !Number.isFinite(size) || size <= 0)) {
    fail("--sizes must be a comma-separated list of positive numbers");
  }
  return sizes;
}

function printDiscovery(venues: Venue[], markets: Market[]): void {
  const pools = venues.flatMap((venue) => venue.pools);
  console.log(`FlashArb M2.5 scanner — Arbitrum One (${CHAIN_ID})`);
  console.log(
    `Markets: ${markets.map((market) => market.id).join(", ")} — loan/quote USDC`,
  );
  console.log(
    `Discovered ${pools.length} pool(s) across ${venues.length} venue/market adapter(s):`,
  );
  for (const market of markets) {
    const marketPools = pools.filter((pool) => pool.marketId === market.id);
    console.log(`  ${market.id} — ${marketPools.length} pool(s)`);
    for (const pool of marketPools) {
      console.log(`    ${pool.label.padEnd(22)} ${pool.address}`);
    }
  }
  console.log("");
}

function errorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const candidate = error as { shortMessage?: string; message?: string };
    return candidate.shortMessage ?? candidate.message ?? String(error);
  }
  return String(error);
}

interface MarketHistory {
  marketId: string;
  scansWithCandidates: number;
  positiveGrossScans: number;
  bestNet: bigint | null;
  bestBlock: bigint | null;
}

function summarizeHistory(results: ScanResult[], markets: Market[]): MarketHistory[] {
  const summaries = new Map<string, MarketHistory>(
    markets.map((market) => [
      market.id,
      {
        marketId: market.id,
        scansWithCandidates: 0,
        positiveGrossScans: 0,
        bestNet: null,
        bestBlock: null,
      },
    ]),
  );

  for (const result of results) {
    for (const market of result.markets) {
      const summary = summaries.get(market.id);
      if (!summary) continue;
      const marketPairs = result.pairs.filter(
        (pair) => pair.marketId === market.id,
      );
      if (marketPairs.some((pair) => pair.grossUsdc > 0n)) {
        summary.positiveGrossScans++;
      }
      if (
        result.candidates.some(
          (candidate) => candidate.marketId === market.id,
        )
      ) {
        summary.scansWithCandidates++;
      }
      for (const pair of marketPairs) {
        if (summary.bestNet === null || pair.netUsdc > summary.bestNet) {
          summary.bestNet = pair.netUsdc;
          summary.bestBlock = result.blockNumber;
        }
      }
    }
  }

  return [...summaries.values()];
}

async function runHistory(
  client: PublicClient,
  venues: Venue[],
  options: ScanOptions,
  blocks: number,
  step: number,
  json: boolean,
  minProfitUsd: number,
): Promise<void> {
  const latest = await client.getBlockNumber();
  const from = latest - BigInt(blocks) + 1n;
  const results: ScanResult[] = [];

  for (let block = from; block <= latest; block += BigInt(step)) {
    const result = await scan(client, venues, { ...options, blockNumber: block });
    results.push(result);
    if (!json) printScanLine(result);
  }

  if (json) {
    console.log(
      toJson({
        fromBlock: from.toString(),
        toBlock: latest.toString(),
        step,
        scans: results,
        marketSummary: summarizeHistory(results, options.markets ?? MARKETS),
      }),
    );
    return;
  }

  const net = (result: ScanResult) => result.best?.netUsdc ?? -(2n ** 255n);
  const sorted = [...results].sort((a, b) =>
    net(a) === net(b) ? 0 : net(a) < net(b) ? 1 : -1,
  );

  console.log(
    `\nPer-market summary (${results.length} scan(s), min profit $${minProfitUsd})`,
  );
  console.log(
    [
      "MARKET".padEnd(12),
      "CAND SCANS".padEnd(12),
      "POS GROSS".padEnd(11),
      "BEST NET".padEnd(14),
      "BLOCK",
    ].join("  "),
  );
  for (const summary of summarizeHistory(results, options.markets ?? MARKETS)) {
    console.log(
      [
        summary.marketId.padEnd(12),
        String(summary.scansWithCandidates).padEnd(12),
        String(summary.positiveGrossScans).padEnd(11),
        (summary.bestNet === null ? "—" : formatUsdc(summary.bestNet, 4)).padEnd(14),
        summary.bestBlock === null ? "—" : String(summary.bestBlock),
      ].join("  "),
    );
  }

  console.log(`\nTop sampled blocks (${results.length} scan(s), min profit $${minProfitUsd})`);
  console.log(
    [
      "BLOCK".padEnd(12),
      "BEST NET".padEnd(14),
      "MARKET".padEnd(12),
      "PAIR",
      "SIZE".padEnd(8),
      "CAND",
    ].join("  "),
  );
  for (const result of sorted.slice(0, 5)) {
    const best = result.best;
    const pair = best
      ? `${best.buyPool.label} -> ${best.sellPool.label}`
      : (result.reason ?? "no pair");
    console.log(
      [
        String(result.blockNumber).padEnd(12),
        (best ? formatUsdc(best.netUsdc, 4) : "—").padEnd(14),
        (best ? best.marketId : "—").padEnd(12),
        pair,
        (best ? `$${best.sizeUsd}` : "—").padEnd(8),
        String(result.candidates.length),
      ].join("  "),
    );
  }

  const top = sorted[0];
  if (top) {
    console.log("\nBest sampled block detail");
    printScanResult(top);
  }
}

async function runWatch(
  client: PublicClient,
  venues: Venue[],
  options: ScanOptions,
  intervalMs: number,
  json: boolean,
): Promise<void> {
  let stopped = false;
  process.once("SIGINT", () => {
    stopped = true;
    if (!json) console.log("\nStopping watch loop.");
  });

  if (!json) {
    console.log(`Watching every ${intervalMs} ms. Press Ctrl+C to stop.\n`);
  }

  while (!stopped) {
    try {
      const result = await scan(client, venues, options);
      if (json) {
        console.log(toJson(result));
      } else {
        printScanLine(result);
        if (result.candidates.length > 0) printScanResult(result);
      }
    } catch (error) {
      console.error(`scan failed: ${errorMessage(error)}`);
    }
    if (!stopped) await delay(intervalMs);
  }
}

async function main(): Promise<void> {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        watch: { type: "boolean", default: false },
        once: { type: "boolean", default: false },
        block: { type: "string" },
        blocks: { type: "string" },
        step: { type: "string" },
        sizes: { type: "string" },
        top: { type: "string" },
        "min-profit": { type: "string" },
        "max-impact": { type: "string" },
        interval: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
      strict: true,
    }));
  } catch (error) {
    console.error(errorMessage(error));
    console.log(HELP);
    process.exitCode = 1;
    return;
  }

  if (values.help) {
    console.log(HELP);
    return;
  }
  if (values.block && values.blocks) {
    fail("--block and --blocks cannot be combined");
  }

  const options: ScanOptions = {
    markets: MARKETS,
    sizesUsd: parseSizes(values.sizes),
    topPairs: values.top ? positiveInt(values.top, SCAN.topPairs, "--top") : undefined,
    minProfitUsd: values["min-profit"]
      ? nonNegative(values["min-profit"], SCAN.minProfitUsd, "--min-profit")
      : undefined,
    maxImpactBps: values["max-impact"]
      ? nonNegative(values["max-impact"], 300, "--max-impact")
      : undefined,
  };
  const minProfitUsd = options.minProfitUsd ?? SCAN.minProfitUsd;
  const intervalMs = positiveInt(values.interval, SCAN.pollIntervalMs, "--interval");

  const client = createPublicClient({
    transport: http(getRpcUrl(), {
      timeout: 15_000,
      retryCount: 2,
      retryDelay: 250,
    }),
  });

  const chainId = await client.getChainId();
  if (chainId !== CHAIN_ID) {
    throw new Error(`RPC is chain ${chainId}, expected ${CHAIN_ID} (Arbitrum One)`);
  }

  const venues = await createVenues(client, MARKETS);
  const poolCount = venues.reduce(
    (total, venue) => total + venue.pools.length,
    0,
  );
  if (poolCount < 2) {
    throw new Error("fewer than two pools discovered; refusing to scan");
  }
  if (!values.json) printDiscovery(venues, MARKETS);

  if (values.watch) {
    await runWatch(client, venues, options, intervalMs, values.json);
    return;
  }

  if (values.block) {
    const blockNumber = BigInt(values.block);
    const result = await scan(client, venues, { ...options, blockNumber });
    if (values.json) console.log(toJson(result));
    else printScanResult(result);
    return;
  }

  if (values.blocks) {
    const blocks = positiveInt(values.blocks, 1, "--blocks");
    const step = positiveInt(values.step, 1, "--step");
    await runHistory(client, venues, options, blocks, step, values.json, minProfitUsd);
    return;
  }

  const result = await scan(client, venues, options);
  if (values.json) console.log(toJson(result));
  else printScanResult(result);
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((error) => {
    console.error(`scan failed: ${errorMessage(error)}`);
    process.exit(1);
  });
