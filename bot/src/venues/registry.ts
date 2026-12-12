import type { PublicClient } from "viem";
import { VENUES } from "../config.ts";
import type { Market } from "../types.ts";
import type { Venue } from "./types.ts";
import { V2Venue } from "./v2.ts";
import { V3Venue } from "./v3.ts";

export async function createVenues(
  client: PublicClient,
  market: Market,
  blockNumber?: bigint,
): Promise<Venue[]> {
  const venues: Venue[] = VENUES.map((config) =>
    config.kind === "v2"
      ? new V2Venue(config, market)
      : new V3Venue(config, market),
  );

  // Discover venues in parallel: each adapter owns its own state.
  await Promise.all(
    venues.map(async (venue) => {
      try {
        await venue.discover(client, market, blockNumber);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`[venues] ${venue.name} discovery failed: ${message}`);
      }
    }),
  );

  return venues.filter((venue) => venue.pools.length > 0);
}
