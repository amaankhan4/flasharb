# RPC latency — measurements and plan

Measured **2026-12-12** from the user's Windows machine against Arbitrum One.
Method: `eth_blockNumber`, 3 warmup calls + 20 samples, sequential.
Command: `npm run bench:rpc` (see `scripts/bench-rpc.mjs`).

| Endpoint | min | p50 | p95 | max |
|---|---|---|---|---|
| Alchemy free tier (`ARBITRUM_RPC_URL`) | 94 ms | **102 ms** | 164 ms | 192 ms |
| Public `arb1.arbitrum.io` | 326 ms | 389 ms | 409 ms | 409 ms |
| Public `arbitrum.llamarpc.com` | — | — | — | failed (`fetch failed`) |

## Findings

- The earlier ~400–550 ms reading was **TLS handshake on first call**; warm
  latency is ~100 ms. Reuse one long-lived client — never create a client per
  request.
- Alchemy free tier is **~4× faster** than the public endpoint from this location.
- p95 is ~1.6× p50: jitter exists. Execution needs timeouts and a re-simulate
  step, not blind retries.
- `llamarpc` was unreachable from this network — don't rely on it.

## Improvement plan (ordered)

1. **Single long-lived viem client** with keep-alive (default in Node/undici).
2. **Batch reads with Multicall3** (`0xcA11…CA11`): fetch many pool states in one
   `eth_call` instead of N round-trips. Biggest scanner win.
3. **Cache static data** at startup: token symbols/decimals, pool addresses,
   ABIs, fee tiers.
4. **Poll once per block** (Arbitrum ~250 ms) or subscribe to `newHeads` over
   WebSocket; avoid tight polling loops.
5. **JSON-RPC batching** for calls that don't fit Multicall.
6. **Fallback provider** (e.g. QuickNode/Infura) for outages; keep Alchemy primary.
7. Only if live results justify it (M4/M5): paid tier, region selection, or a VPS
   colocated with the RPC.

## Not doing yet

- Running a local Arbitrum node (heavy; not needed for M2).
- Rewriting the scanner in Rust (latency is network-bound, not CPU-bound).

## Rule of thumb

Always benchmark with warm connections and report **p50/p95**, not the first
call. Re-run `npm run bench:rpc` after changing providers.
