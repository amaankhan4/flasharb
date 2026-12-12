# FlashArb — Project Plan & Status

**Last updated:** 2026-12-12
**Current milestone:** M2.5 — Arbitrum-native markets (M2 scanner complete)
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
| DEX venues | Uniswap V3, Uniswap V2, SushiSwap V2, Camelot V2 | 4 venue adapters; shared interface; 7 WETH/USDC pools discovered |
| Loan asset | native USDC (`0xaf88…`) | deepest stable liquidity on Aave Arbitrum |
| Market strategy | start WETH/USDC, then 2–4 **Arbitrum-native** markets | user accepts moderate risk; avoid long-tail memecoins |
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

### M2.5 — Arbitrum-native markets (current)
- [ ] Verify token addresses, pools and Aave reserves for Tier B natives
  (GMX, PENDLE, GRAIL, MAGIC, RDNT — keep only liquid, standard ERC-20s)
- [ ] Generalize config from one `MARKET` to a `MARKETS` registry
- [ ] Make sizing/price math token-decimal-generic (USDC 6, WBTC 8, most others 18)
- [ ] Scan 2–4 markets per block and rank opportunities globally
- [ ] Historical scan each market; drop markets with no executable edge
- [ ] Update docs, tests, commit

**Acceptance:** at least one native market with repeatable net-positive historical
candidates at a realistic size, **or** a documented “none found” with the exact
screen used. No live transactions in this milestone.

### M3 — Strategy + guardrails
- [ ] Swap routing in `_executeStrategy` (single-hop first)
- [ ] `minProfit`, deadline, pause/owner controls
- [ ] Fork test: full flash loan + swaps + repay + profit
- [ ] Dry-run mode (simulate only, never send)
- [ ] Deploy script + contract verification

**Acceptance:** 50+ simulations; profit estimates within ~10% of fork results.

### M4 — Tiny live run (Arbitrum One)
- [ ] Gas wallet funded with <= $50 (requires user approval)
- [ ] Daily gas cap, kill switch, structured logs + P&L ledger
- [ ] First live transactions; monitor and record results

**Acceptance:** 7 days without incident; report win rate, gas spent, net P&L.

### M5 — Iterate (optional)
- More venues, latency tuning, private RPC, Rust hot path, gas prediction.

## 5. Current state / handoff

**M1:** contracts + mocks + integration tests complete; 4/4 tests green.

**M2 scanner (2026-12-12):**
- Modules: `config`, `types`, `abis`, `multicall`, `math`, `costs`, `scanner`,
  `format`, `index`; venue adapters `v2`, `v3`, `registry`.
- 4 venues / 7 pools: Uniswap V3 (0.01/0.05/0.3/1%), Uniswap V2, SushiSwap V2,
  Camelot V2. Native USDC is the loan and quote asset.
- Quote engine: V2 uses constant-product math locally; V3 uses Quoter V1 calls
  batched through Multicall3. V2 math matched all three routers exactly.
- Fork simulation on Arbitrum at a historical block executed both legs through
  the real routers; WETH out and USDC out matched scanner quotes to **0 bps**.
- Historical sample: 50 blocks over ~100,000 blocks (step 2,000, ~7 hours).
  **Zero** positive-gross or positive-net WETH/USDC cycles. The market is tight.
- Unit tests: 11/11 passing (`npm run test:bot`).
- CLI: `npm run scan`, `--watch`, `--block`, `--blocks`, `--step`, `--sizes`,
  `--top`, `--json`. Warm scan ~0.6 s; one-shot CLI ~3.7 s including startup.
- No wallet key set; nothing deployed; no live transactions.

**RPC:** Alchemy free tier warm p50 ~102 ms / p95 ~164 ms; public ~389 ms p50.
See `docs/LATENCY.md`.

**Next actions (in order):**
1. Commit M2 baseline (scanner, tests, fork simulation, docs).
2. Verify Tier B natives: token address, decimals, standard ERC-20 behaviour,
   pools across the 4 venues, and Aave reserve status. Drop anything thin.
3. Add `MARKETS` registry + decimal-generic math; scan 2–4 markets per block.
4. Historical-scan each market; keep only those with net-positive candidates.
5. Then start M3: implement `_executeStrategy` and full flash-loan fork test.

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
- Template sample files (Counter, Ignition demo, send-op-tx) are removed;
  deployment scripts arrive in M3.

## 6. Budget & metrics

- Initial live budget: **$0–50** (user's decision).
- Proposed max daily gas: **$5** (user can change).
- Track: simulated opportunities/day, simulation accuracy, live attempts,
  win rate, gas per attempt, net USD P&L.

## 7. Open questions

- Which Tier B natives actually have two executable pools and enough depth?
  Candidates: GMX, PENDLE, GRAIL, MAGIC, RDNT. Verify before enabling.
- Is GRAIL/MAGIC liquidity sufficient at $10–100, or only headline spreads?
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
