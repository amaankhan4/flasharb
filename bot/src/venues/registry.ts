import type { PublicClient } from "viem";
import { MARKETS, VENUES } from "../config.ts";
import type { Market } from "../types.ts";
import type { Venue } from "./types.ts";
import { V2Venue } from "./v2.ts";
import { V3Venue } from "./v3.ts";

/** Discovery is startup-only; cap concurrency to avoid free-tier RPC bursts. */
const DISCOVERY_CONCURRENCY = 6;

async function eachLimit<T>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (true) {
        const index = next++;
        if (index >= items.length) return;
        await run(items[index]);
      }
    },
  );
  await Promise.all(workers);
}

interface VenueEntry {
  venue: Venue;
  market: Market;
}

/**
 * Build one adapter per (market, venue) pair. Pool state is per adapter, so the
 * scanner sees every market's pools and can rank results globally.
 */
export async function createVenues(
  client: PublicClient,
  markets: Market[] = MARKETS,
  blockNumber?: bigint,
): Promise<Venue[]> {
  const entries: VenueEntry[] = markets.flatMap((market) =>
    VENUES.map((config) => ({
      market,
      venue:
        config.kind === "v2"
          ? new V2Venue(config, market)
          : new V3Venue(config, market),
    })),
  );

  await eachLimit(entries, DISCOVERY_CONCURRENCY, async ({ venue, market }) => {
    try {
      await venue.discover(client, market, blockNumber);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[venues] ${venue.name} discovery failed: ${message}`);
    }
  });

  return entries
    .map((entry) => entry.venue)
    .filter((venue) => venue.pools.length > 0);
}
