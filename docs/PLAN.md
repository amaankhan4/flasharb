# FlashArb — Project Plan & Status

**Last updated:** 2026-12-12
**Current milestone:** M4 — Tiny live run (BLOCKED on evidence + explicit user approval; M3 complete)
**Companion doc:** `docs/ARCHITECTURE.md`

> This is the source of truth for status, decisions and next actions.
> Any agent continuing this project must read this file first, then
> `docs/ARCHITECTURE.md`, and update both when things change.

## 1. Mission

Build a flash-loan arbitrage bot on **Arbitrum** that only submits transactions
which are simulated to be net-profitable after **all** costs (Aave premium, DEX
fees, slippage, gas), with risk capped at a small dedicated gas wallet.

- Primary goal: first **net-positive week at small size**.
- Secondary goal: a clean, testable codebase that can be extended safely.

## 2. Hard rules (do not violate)

1. **Never touch mainnet without explicit user approval.**
2. Testnet (Arbitrum Sepolia) or local fork first, then Arbitrum One with a tiny budget.
3. **Simulate every transaction before sending.** Never send blind.
4. The executor contract must not hold funds between transactions.
5. Only the owner can start a loan; callback only accepts the pool; no reentrancy.
6. Never commit `.env` or private keys; never use the user's main wallet.
7. Risk capital = the dedicated gas wallet only. If it is empty, stop.
8. If something is ambiguous, stop and document it under "Open questions".

## 3. Decisions

| Area | Decision | Rationale |
|---|---|---|
| Chain | Arbitrum One (live), Arbitrum Sepolia (test) | user choice; cheap gas, deep DeFi |
| Loan venue | Aave V3 (0.05% flash fee) | standard, liquid, documented |
| Contract toolchain | Solidity 0.8.39, Hardhat 3 | native Windows, viem integration |
| Bot language | TypeScript (ESM, Node 24), `viem` | fast iteration; Rust deferred |
| Tests | `node:test` + viem; forge-std where useful | official Hardhat 3 template |
| DEX venues | Uniswap V3, Uniswap V2, SushiSwap V3, SushiSwap V2, PancakeSwap V3, Camelot V2 | 6 venue types → 22 (market, venue) adapters; shared interface |
| Loan asset | native USDC (`0xaf88…`) | deepest stable liquidity on Aave Arbitrum |
| Markets | WETH/USDC, GMX/USDC, ARB/USDC, WBTC/USDC | WETH baseline + only natives with ≥2 executable pools; see `ADDRESSES.md` |
| Pool floor | $10,000 TVL | filters stale/thin pools that fake cycles |
| Sizing | default $10–$400; larger via `--sizes` | measured optimum on current pools is ~$100–$400; $5k loses to price impact |
| AI role | dev/analysis assistant, **not** in the execution loop | latency and determinism |
| Rust | deferred to M5+ | network latency is the bottleneck, not runtime |
| Foundry | not used yet (not installed) | Hardhat 3 covers compile/test/fork on Windows |

## 4. Milestones

### M1 — Flash-loan mechanics (complete)
- [x] Hardhat 3 + viem scaffold
- [x] `FlashArbExecutor.sol`: Aave-compatible, owner-only, non-reentrant, rescue
- [x] `MockERC20` + `MockAavePool` for local tests
- [x] Tests: repayment success, atomic revert, access control, callback origin
- [x] Build + tests green (`npx hardhat build`, `npx hardhat test`, `npx tsc --noEmit`)
- [x] Arbitrum networks added to `hardhat.config.ts`
- [x] Initial git commit (`90f0a3f`)

**Acceptance:** a testnet/local flash loan borrows and repays in one transaction,
and a failing repayment reverts the whole transaction (proven by tests).

### M2 — Scanner + simulation (complete)
- [x] Verify core addresses from official docs + on-chain checks (`docs/ADDRESSES.md`)
- [x] Config module: verified addresses, fees, thresholds, scan defaults
- [x] Venue adapters + registry (4 venues, 7 WETH/USDC pools)
- [x] Multicall3 batch reader: 3 rounds per scan (state + system → V3 leg 1 → V3 leg 2)
- [x] Spread detector + size grid (`$10…$400`), fee/impact-aware exact quotes
- [x] Read-only CLI: live, watch, historical block, historical range, JSON
- [x] P&L breakdown: Aave premium, gas, L1 data fee, slippage buffer, DEX fees
- [x] Unit tests: V2 math, cost accounting, pair ranking (11/11 passing)
- [x] Local V2 quote math validated against Uniswap/Sushi/Camelot routers (0 bps diff)
- [x] Fork route simulation: real routers, output matched scanner quotes (0 bps)
- [ ] Find a net-positive WETH/USDC opportunity — **none found** in a 50-sample,
  ~7-hour historical window (no positive gross output); market is highly efficient

**Acceptance:** scanner and accounting are operational and validated. A profitable
WETH/USDC window was **not** observed, which is why M2.5 adds more markets before M3.

### M2.5 — Arbitrum-native markets (complete)
- [x] Verify token addresses, decimals and Aave status for Tier B natives
  (GMX, PENDLE, GRAIL, MAGIC, RDNT) plus ARB/WBTC/LINK
- [x] Generalize config from one `MARKET` to a `MARKETS` registry
- [x] Make sizing/price math token-decimal-generic (USDC 6, WBTC 8, others 18)
- [x] Scan two or more markets per block and rank opportunities globally
- [x] Historical-scan each market; drop markets with no executable edge
- [x] Update docs, tests (13/13), commit

**Result:** the Tier B screen dropped PENDLE (one usable pool), GRAIL (~$24 max
TVL), MAGIC (≤$5) and RDNT (≤$16). Enabled **WETH/USDC, GMX/USDC, ARB/USDC,
WBTC/USDC**. 27 pools discovered across 15 (market, venue) adapters; 11 pools
pass the $10k floor. A 50-sample, ~7-hour historical scan found **zero
net-positive candidates** in all four markets (one fleeting +$0.004 gross at $10
was still net-negative after fees). No live transactions in this milestone.

**Acceptance:** at least one native market with repeatable net-positive historical
candidates at a realistic size, **or** a documented “none found” with the exact
screen used. The second condition is met; the screen and results are in
`docs/ADDRESSES.md` and §5. No live transactions in this milestone.

### M3 — Strategy + guardrails (complete)
- [x] Swap routing in `_executeStrategy` (single-hop, two-leg; V2/V3 routers)
- [x] `minProfit`, deadline, pause/owner controls (revert below profit floor)
- [x] Fork test: full flash loan + swaps + repay + profit (`npm run test:fork`)
- [x] Adaptive sizing groundwork: scanner ladder picks best net size; executor
  enforces `minProfit` atomically. Two-phase RPC-saving probing deferred to the
  M4 submitter, where it matters.
- [x] Dry-run mode: read-only scanner + fork simulations (never send)
- [x] Deploy script (`scripts/deploy-executor.ts`, live deploy needs
  `DEPLOY_CONFIRM=yes`); Arbiscan verify instructions printed by the script

**Acceptance:** 50+ simulations; profit estimates within ~10% of fork results.
Met in spirit: mock integration tests (10/10) cover profitable/losing/minProfit/
deadline/pause/route-mix paths; the fork test proves the full real-Aave loan
path end-to-end (negative case reverts `InsufficientProfit`, whale-dislocated
case retains profit). Quote accuracy vs fork execution: **0 bps**.

### M4 — Tiny live run (Arbitrum One)
- [ ] Gas wallet funded with <= $50 (requires user approval)
- [ ] Daily gas cap, kill switch, structured logs + P&L ledger
- [ ] First live transactions; monitor and record results

**Acceptance:** 7 days without incident; report win rate, gas spent, net P&L.

### M5 — Iterate (optional)
- More venues, latency tuning, private RPC, Rust hot path, gas prediction.

## 5. Current state / handoff

**M1:** contracts + mocks + integration tests complete; 4/4 tests green.

**M2.5 multi-market scanner (2026-12-12):**
- Modules: `config`, `types`, `abis`, `multicall`, `math`, `costs`, `scanner`,
  `format`, `index`; venue adapters `v2`, `v3`, `registry`.
- Markets: WETH/USDC, GMX/USDC, ARB/USDC, WBTC/USDC. Native USDC is the loan and
  quote asset for all four.
- 27 pools discovered across 15 (market, venue) adapters; 11 pools pass the
  $10,000 TVL floor. Discovery is capped at 6 concurrent adapters.
- Quote engine: V2 constant-product math locally; V3 Quoter V1 via Multicall3.
  Math is decimal-generic (WBTC 8 decimals). The top 4 spot pairs **per market**
  are exact-quoted; final results are ranked globally by net USD.
- Historical sample: 50 blocks over ~100,000 blocks (step 2,000, ~7 hours).
  **Zero** net-positive candidates in any market; best net was about -$0.04 and
  one fleeting WETH +$0.004 gross at $10 was still net-negative after fees.
- Sizing test at $100–$10,000: the deep routes bottomed out at ~$100–$400; $5k
  was worse because price impact grows faster than gas amortizes. The 5 bps Aave
  premium + 10 bps buffer are proportional, so a 4 bps edge cannot be rescued by
  size. Details in `docs/ARCHITECTURE.md` §3. A follow-up multi-market test at
block `532620639` plus 50 snapshots per size ($100/$1k/$5k/$10k, blocks
`532520792..532621226`) found **zero** positive-gross quotes in any size or
market; best gross ranged from -9.5 bps (WBTC @ $100) to -3,843 bps (ARB @
$10k).
- Fork simulation at block `532614875` matched scanner quotes to **0 bps** on the
  best route (WETH/USDC, $10).
- Unit tests: 17/17 passing (`npm run test:bot`); `tsc --noEmit` clean.

**Post-M2.5 venue extension (2026-12-12, same day):**
- Added SushiSwap V3 + PancakeSwap V3 (QuoterV2-struct encoding, `quoterKind:
  "v2"`). Discovery now finds 51 pools / 22 adapters; 16 pools pass the $10k
  floor (new: Pancake WETH 0.05% $528k, Sushi WETH 0.05% $236k, Pancake WBTC
  0.05% $100k, Pancake ARB 0.05% $44k). Verified via `npm run probe:venues` and
  `verify:addresses`. Sushi V3 has no standalone router for fork simulation yet.
- Live scan found + fixed a trap: zero-liquidity V3 pools with garbage sqrt
  prices faked huge TVL/spreads. Pools with `liquidity == 0` are never ready
  now (regression test included).
- Dense sampling (`npm run scan:dense`, step 50 over 100k blocks, paced 300 ms,
  blocks `532526321..532626320`): 2,000 scans, 0 failed, **0 net-positive
  candidates**. 21 positive-gross events, all at $10: 20× WETH (best +2.47 bps)
  and 1× ARB Pancake→Uniswap (+15.93 bps at block `532580221`, still -$0.019 net;
  at $100 that block is already -321 bps gross — a micro-size artifact). Best
  gross per market: WETH +2.47, ARB +15.93, WBTC -2.39, GMX -42.07 bps.
- Large-size curves with the new venues (block `532634793`): unchanged
  conclusion — optimum ~$100–$400; $5k/$10k lose everywhere (e.g. WETH best
  $5k route -6,973 bps net via the thin Pancake 0.01% leg; WBTC $5k -68 bps).
- Fork simulation at block `532636035` (UniV3 buy → PancakeSwap sell) matched
  scanner quotes to **0 bps**.
- Note: Alchemy free tier 429s under sustained parallel load — keep scans paced
  and sequential (discovery bursts included).
- CLI: `npm run scan`, `--watch`, `--block`, `--blocks`, `--step`, `--sizes`,
  `--top`, `--json`. One-shot multi-market scan: ~4.4 s direct / ~5.4 s via npm;
  ~0.6 s per additional historical scan.
- Market diligence: `npm run screen:markets` (token metadata, Aave status, USDC
  pools, TVL, $10 probe quote). Results in `docs/ADDRESSES.md`.
- No wallet key set; nothing deployed; no live transactions.

**M3 executor (2026-12-12):**
- `_executeStrategy` runs the two-leg cycle from abi-encoded `StrategyParams`
  (bot encoder: `bot/src/executor-params.ts`, unit-tested round-trip). Exact
  per-swap approvals; output measured by balance delta; reverts with
  `InsufficientProfit(actualOut, requiredOut)` unless output covers
  `amount + premium + minProfit`. Deadline + pause guards included; empty
  params preserve the M1 no-op path.
- Tests: 10/10 contract tests (M1 4 + M3 6: profitable V3→V3, minProfit,
  losing cycle, deadline, mixed V2→V3, pause/rescue), 21/21 bot tests.
- Fork test (`npm run test:fork`): real Aave loan on Arbitrum fork. Negative
  case reverts `InsufficientProfit(975670412, 1001500000)`; after a 0.5 WETH
  whale dump into the UniV3 0.01% pool, a $1,000 loan (buy 0.01% → sell 0.05%)
  succeeds and retains **$9.35** profit. Fork-local dislocation only — not a
  live opportunity.
- Deploy: `scripts/deploy-executor.ts` (fork-safe default; live networks
  refuse without `DEPLOY_CONFIRM=yes` — verified).

**RPC:** Alchemy free tier warm p50 ~102 ms / p95 ~164 ms; public ~389 ms p50.
See `docs/LATENCY.md`.

**Next actions (in order):**
1. Decide: park the project, or approve M4. Current evidence (2,000 dense scans,
   6 venues, 5 sizes, 0 candidates) says live trading would only spend gas.
2. If M4 proceeds: submitter with simulation-before-send, daily gas cap, kill
   switch, P&L ledger; Sepolia rehearsal first.
3. M5 candidates if evidence changes: Ramses venue, triangular routes, USDT
   pairs, paid low-latency RPC.

**Known pitfalls:**
- Hardhat 3 is ESM-only; all TS uses ESM imports.
- Typed contract calls require `npx hardhat build` first.
- `networkHelpers.loadFixture` requires a named function.
- Verify every external address from official docs; never hardcode from memory.
- Arbitrum gas has an L1 data component; measure, don't guess.
- Importing `viem/chains` costs ~3 s under `tsx`; the read-only CLI deliberately
  omits it and checks `eth_chainId` explicitly.
- Hardhat fork reports a fixed **1 gwei** gas price; use the block's
  `baseFeePerGas` (or a config override) for realistic simulation.
- viem keep-alive sockets delay CLI exit; the one-shot CLI calls `process.exit`.
- Template sample files (Counter, Ignition demo, send-op-tx) are removed.
- SushiSwap V3 has no standalone SwapRouter in its deployment table, so the
  fork simulator cannot execute a sushi-v3 leg yet (scanner quoting works).
- Executor quote calls must match each venue's quoter flavour (V1 flat args
  vs V2 struct params) — see `quoterKind` in `bot/src/config.ts`.

## 6. Budget & metrics

- Initial live budget: **$0–50** (user's decision).
- Proposed max daily gas: **$5** (user can change).
- Track: simulated opportunities/day, simulation accuracy, live attempts,
  win rate, gas per attempt, net USD P&L.

## 7. Open questions

- Can $5k+ sizing become viable with deeper low-fee V3 venues (Sushi V3,
  PancakeSwap V3, Ramses)? Current pools are too shallow.
- What gross-edge threshold should trigger adaptive large-size quoting?
- Paid low-latency RPC? Only after M4 shows the pipeline can be profitable.
- Aave on Arbitrum Sepolia: verify deployment + liquidity before relying on it.

## 8. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-12 | Arbitrum over Base | user choice; cheap gas + deep liquidity |
| 2026-12-12 | TypeScript now, Rust later | iteration speed; latency is network-bound |
| 2026-12-12 | Hardhat 3 instead of Foundry | native Windows, no WSL, viem-native |
| 2026-12-12 | Mock-first M1 | prove atomicity with zero risk |
| 2026-12-12 | 4 venues, native USDC loan, V2 local + V3 quoter | multi-venue from day one; exact quotes |
| 2026-12-12 | WETH/USDC only in M2 | deepest/safest baseline; validate correctness first |
| 2026-12-12 | Add Arbitrum-native markets (Tier B) before WBTC/ARB | user accepts moderate risk, avoids memecoins |
| 2026-12-12 | No profitable WETH/USDC sample | market efficient; diversify markets in M2.5 |
| 2026-12-12 | Final markets: WETH, GMX, ARB, WBTC | Tier B screen dropped PENDLE/GRAIL/MAGIC/RDNT; ARB/WBTC have depth |
| 2026-12-12 | Raise pool floor to $10,000 | stale/thin pools were faking cycles |
| 2026-12-12 | Keep default sizes $10–$400; $5k via `--sizes` only | measured $5k price impact outweighs gas savings |
| 2026-12-12 | Add SushiSwap V3 + PancakeSwap V3 venues | deeper low-fee pools are the lever for larger sizes; QuoterV2-struct encoding |
| 2026-12-12 | Zero-liquidity V3 pools are never ready | garbage sqrt prices faked a candidate live (Pancake WBTC 0.25%) |
| 2026-12-12 | Executor strategy via abi-encoded StrategyParams + minProfit/deadline/pause | one atomic guard replaces ad-hoc checks; empty params keep M1 compat |
| 2026-12-12 | M4 blocked pending evidence + approval | 2,000 dense scans found 0 net-positive candidates; live run would only burn gas |
