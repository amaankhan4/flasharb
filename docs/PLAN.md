# FlashArb — Project Plan & Status

**Last updated:** 2026-12-12
**Current milestone:** M1 — flash-loan mechanics (contracts + local tests)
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
| DEX venues | **Multi-venue scanner from day one**; initial whitelist: Uniswap V3 + 2 Arbitrum-native DEXes (Camelot, Sushi/Ramses — final pick in M2) | shared adapter interface; execution uses the best 2-leg pair, triangular cycles later |
| AI role | dev/analysis assistant, **not** in the execution loop | latency and determinism |
| Rust | deferred to M5+ | network latency is the bottleneck, not runtime |
| Foundry | not used yet (not installed) | Hardhat 3 covers compile/test/fork on Windows |

## 4. Milestones

### M1 — Flash-loan mechanics (current)
- [x] Hardhat 3 + viem scaffold
- [x] `FlashArbExecutor.sol`: Aave-compatible, owner-only, non-reentrant, rescue
- [x] `MockERC20` + `MockAavePool` for local tests
- [x] Tests: repayment success, atomic revert, access control, callback origin
- [x] Build + tests green (`npx hardhat build`, `npx hardhat test`, `npx tsc --noEmit`)
- [x] Arbitrum networks added to `hardhat.config.ts`
- [x] Initial git commit (`90f0a3f`)

**Acceptance:** a testnet/local flash loan borrows and repays in one transaction,
and a failing repayment reverts the whole transaction (proven by tests).

### M2 — Scanner + simulation
- [x] Verify core addresses from official docs + on-chain checks (`docs/ADDRESSES.md`)
- [ ] Config module: RPC URLs, verified addresses, thresholds
- [ ] Venue adapters + registry; pool watcher for the initial whitelist (3+ venues)
- [ ] Multicall3 batch reader for pool state (one RPC call per block)
- [ ] Spread detector + optimal-size calculation (fee/slippage aware)
- [ ] Read-only CLI: scan live Arbitrum, print candidates + estimated net profit
- [ ] Fork simulation of at least one real historical opportunity
- [ ] P&L breakdown: Aave premium, DEX fees, slippage, gas

**Acceptance:** a script that scans live Arbitrum, finds a spread, and reports a
simulated net profit/loss with correct accounting.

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

**Done:** scaffold, contracts, mocks, integration tests, Arbitrum network config,
sample cleanup. Verified on 2026-12-12: solc 0.8.39 compile OK, 4/4 node:test
tests passing, `tsc --noEmit` clean.
**RPC configured:** Arbitrum One + Arbitrum Sepolia URLs in `.env`, both verified
with `scripts/check-rpc.mjs` (chain IDs 42161 / 421614). Gas ~0.02 gwei.
No wallet key set yet (not needed until M4).

**Addresses verified (2026-12-12):** Aave V3 Pool (0.05% premium confirmed on-chain),
USDC/USDC.e/WETH/ARB, Uniswap V3 Factory + SwapRouter + SwapRouter02 + Quoter,
Camelot V2 Router/Factory and V3 SwapRouter, Multicall3. Details in
`docs/ADDRESSES.md`, reproducible with `npm run verify:addresses`.

**Latency baseline (2026-12-12):** Alchemy free tier warm p50 ~102 ms / p95 ~164 ms;
public endpoint ~389 ms p50. See `docs/LATENCY.md`. Next optimization: Multicall3
batching + one long-lived client.

**Next actions (in order):**
1. Start M2: verify Arbitrum addresses (see `docs/ADDRESSES.md`), build scanner.
2. Choose the second DEX after a liquidity check (open question §7).

**Known pitfalls:**
- Hardhat 3 is ESM-only; all TS uses ESM imports.
- Typed contract calls require `npx hardhat build` first.
- `networkHelpers.loadFixture` requires a named function.
- Verify every external address from official docs; never hardcode from memory.
- Arbitrum gas has an L1 data component; measure, don't guess.
- Template sample files (Counter, Ignition demo, send-op-tx) are removed;
  deployment scripts arrive in M3.

## 6. Budget & metrics

- Initial live budget: **$0–50** (user's decision).
- Proposed max daily gas: **$5** (user can change).
- Track: simulated opportunities/day, simulation accuracy, live attempts,
  win rate, gas per attempt, net USD P&L.

## 7. Open questions

- Final initial venue whitelist (target 3–4): Uniswap V3 + Camelot + Sushi/Ramses.
  Decide in M2 after liquidity/interface checks. The scanner supports N venues;
  only whitelisted venues can go live.
- Paid low-latency RPC? Only after M4 shows the pipeline can be profitable.
- Aave on Arbitrum Sepolia: verify deployment + liquidity before relying on it.

## 8. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-12 | Arbitrum over Base | user choice; cheap gas + deep liquidity |
| 2026-12-12 | TypeScript now, Rust later | iteration speed; latency is network-bound |
| 2026-12-12 | Hardhat 3 instead of Foundry | native Windows, no WSL, viem-native |
| 2026-12-12 | Mock-first M1 | prove atomicity with zero risk |
