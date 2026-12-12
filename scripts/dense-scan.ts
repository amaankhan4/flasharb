#!/usr/bin/env node
// Dense historical scan: sample many blocks, record every positive-gross pair
// and each market's best gross edge. Read-only complement to the sparse
// `--blocks --step 2000` screen: catches transient dislocations that coarse
// sampling misses.
//
// Run: npm run scan:dense -- <spanBlocks> <step> [outJson]
import { writeFileSync } from "node:fs";
import { createPublicClient, http } from "viem";
import { MARKETS, getRpcUrl } from "../bot/src/config.ts";
import { createVenues } from "../bot/src/venues/registry.ts";
import { scan } from "../bot/src/scanner.ts";

const span = BigInt(process.argv[2] ?? "100000");
const step = BigInt(process.argv[3] ?? "50");
const outPath = process.argv[4];
const delayMs = Number(process.argv[5] ?? "300");

const client = createPublicClient({
  transport: http(getRpcUrl(), { timeout: 15_000, retryCount: 2, retryDelay: 250 }),
});

const latest = await client.getBlockNumber();
const from = latest - span + 1n;
const venues = await createVenues(client, MARKETS);
const poolCount = venues.reduce((n, v) => n + v.pools.length, 0);
console.log(
  `dense-scan span=${span} step=${step} from=${from} to=${latest} ` +
    `pools=${poolCount} adapters=${venues.length}`,
);

interface GrossEvent {
  block: string;
  marketId: string;
  buy: string;
  sell: string;
  sizeUsd: number;
  grossBps: number;
  grossUsd: number;
  netUsd: number;
  impactBps: number;
}

const events: GrossEvent[] = [];
const bestByMarket = new Map<string, GrossEvent>();
let scans = 0;
let candidateScans = 0;
let failedScans = 0;

for (let block = from; block <= latest; block += step) {
  let result;
  try {
    result = await scan(client, venues, { markets: MARKETS, blockNumber: block });
  } catch (error) {
    failedScans++;
    const message = error instanceof Error ? error.message : String(error);
    console.log(`scan failed at block ${block} (#${failedScans}): ${message.slice(0, 160)}`);
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs * 4));
    continue;
  }
  scans++;
  if (result.candidates.length > 0) candidateScans++;

  for (const p of result.pairs) {
    const grossUsd = Number(p.grossUsdc) / 1e6;
    const grossBps = (grossUsd / p.sizeUsd) * 10_000;
    const ev: GrossEvent = {
      block: block.toString(),
      marketId: p.marketId,
      buy: p.buyPool.label,
      sell: p.sellPool.label,
      sizeUsd: p.sizeUsd,
      grossBps,
      grossUsd,
      netUsd: Number(p.netUsdc) / 1e6,
      impactBps: p.impactBps,
    };
    const current = bestByMarket.get(p.marketId);
    if (!current || ev.grossBps > current.grossBps) bestByMarket.set(p.marketId, ev);
    if (p.grossUsdc > 0n) {
      events.push(ev);
      console.log(
        `POSITIVE GROSS block=${ev.block} ${ev.marketId} ${ev.buy} -> ${ev.sell} ` +
          `size=$${ev.sizeUsd} gross=${ev.grossBps.toFixed(2)}bps ($${ev.grossUsd.toFixed(4)}) ` +
          `net=$${ev.netUsd.toFixed(4)} impact=${ev.impactBps}bps`,
      );
    }
  }

  if (scans % 200 === 0) {
    console.log(
      `... ${scans} scans, block ${block}, positiveGrossEvents=${events.length}, candidateScans=${candidateScans}, failed=${failedScans}`,
    );
  }
  if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
}

events.sort((a, b) => b.grossBps - a.grossBps);
const summary = {
  span: span.toString(),
  step: step.toString(),
  fromBlock: from.toString(),
  toBlock: latest.toString(),
  scans,
  candidateScans,
  failedScans,
  positiveGrossEvents: events.length,
  bestByMarket: Object.fromEntries(bestByMarket),
  topEvents: events.slice(0, 30),
};
console.log("\n=== SUMMARY ===");
console.log(JSON.stringify(summary, null, 2));
if (outPath) {
  writeFileSync(outPath, JSON.stringify({ ...summary, events }, null, 2));
  console.log(`wrote ${outPath}`);
}
