# FlashArb — Architecture

**Status:** M3 complete (on-chain two-leg strategy + guardrails + full
flash-loan fork test). M4 (live run) is blocked on evidence and explicit user
approval. Update this file whenever the design changes.

## 1. Overview

Two layers:

- **On-chain:** `FlashArbExecutor` (Solidity) borrows, executes the strategy,
  and repays — all in one transaction.
- **Off-chain:** a TypeScript bot finds opportunities, sizes them, simulates,
  and (in M4) submits transactions.

```
┌──────────────┐  1. discover + read pools   ┌──────────────┐
│  DEX pools   │◄────────────────────────────│   Scanner    │
└──────────────┘                             └──────┬───────┘
                                                    │ 2. candidate + size
                                             ┌──────▼───────┐
                                             │  Simulator   │  (fork / eth_call)
                                             └──────┬───────┘
                                                    │ 3. profitable only
                                             ┌──────▼───────┐
                                             │  Submitter   │──► RPC ──► Arbitrum
                                             └──────┬───────┘
                                                    │ 4. requestFlashLoan
┌──────────────────────────────────────────┐        │
│ FlashArbExecutor (on-chain)              │◄───────┘
│  Aave.flashLoanSimple                    │
│   → executeOperation                     │
│     → strategy: swaps on DEX A/B         │
│     → approve amount + premium           │
│     → pool pulls repayment               │
│  profit remains → owner withdraws        │
└──────────────────────────────────────────┘
```

## 2. On-chain layer

### Files

| File | Purpose |
|---|---|
| `contracts/FlashArbExecutor.sol` | Aave V3 receiver; two-leg strategy; `minProfit`/deadline/pause guards; rescue |
| `contracts/interfaces/IFlashLoan.sol` | Minimal `IERC20`, `IAavePool`, `IFlashLoanReceiver` |
| `contracts/interfaces/IDexRouters.sol` | Minimal V3 `exactInputSingle` + V2 `swapExactTokensForTokens` surfaces |
| `contracts/mocks/MockERC20.sol` | Test token with open minting (never for production) |
| `contracts/mocks/MockAavePool.sol` | Test pool enforcing same-tx repayment |
| `contracts/mocks/MockV3Router.sol` / `MockV2Router.sol` | Rate-configurable test routers |

### Aave `flashLoanSimple` flow

1. Owner calls `requestFlashLoan(asset, amount, params)`.
2. Executor calls `pool.flashLoanSimple(address(this), asset, amount, params, 0)`.
3. Aave transfers `amount` to the executor and calls
   `executeOperation(asset, amount, premium, initiator = executor, params)`.
4. `_executeStrategy` (M3) executes the two-leg cycle encoded in `params`
   (`StrategyParams`: base token, buy/sell routers + V3 fees or V2 flags,
   `minProfit`, `deadline`; bot encoder in `bot/src/executor-params.ts`).
   Exact per-swap approvals only; output measured by balance delta. It
   reverts with `InsufficientProfit` unless output covers
   `amount + premium + minProfit` — a losing cycle can never partially run.
   Empty params keep the M1 no-op path. `paused` (owner-set) blocks new
   loans; `rescue` stays available while paused.
5. Executor approves `amount + premium` to the pool.
6. Aave pulls repayment via `transferFrom`.
7. Leftover tokens are profit. The owner withdraws them (`rescue` today;
   a dedicated `withdrawProfit` can be added in M3).

### Invariants

- Callback: `msg.sender == pool` and `initiator == address(this)`.
- No funds retained between transactions (tests assert executor balance = 0).
- `requestFlashLoan` is `onlyOwner` + `nonReentrant` + not paused.
- `rescue` is disabled while a loan is active.
- `minProfit`, deadline, and pause are enforced in the executor (M3).

### Design choices

- **No proxy/upgradeability:** redeploy on strategy change. Simpler and safer.
- **Strategy in the executor for M3.** Split into strategy modules only if needed.
- **Exact allowances**, set per transaction; never infinite approvals.
- Minimal `IERC20` today. Consider OpenZeppelin `SafeERC20` before mainnet or
  when supporting non-standard tokens. USDC on Arbitrum is standard, but be defensive.

## 3. Off-chain bot

### Implemented modules (M2)

| Module | Responsibility |
|---|---|
| `bot/src/config.ts` | verified addresses, markets, venues, fee tiers, costs, scan defaults |
| `bot/src/types.ts` | `Token`, `Market`, `PoolRef`, `PoolMetrics`, `PairResult`, `ScanResult` |
| `bot/src/abis.ts` | minimal ABIs (ERC-20, V2, V3, Quoter, Multicall3, Aave) |
| `bot/src/multicall.ts` | Multicall3 `aggregate3` batching + decode-task runner |
| `bot/src/math.ts` | decimal-generic V2/V3 spot math, output, impact, USD/gas conversion |
| `bot/src/costs.ts` | premium + gas + L1 + slippage accounting |
| `bot/src/venues/types.ts` | shared `Venue` interface |
| `bot/src/venues/v2.ts` | V2 discovery, reserves, local constant-product quotes |
| `bot/src/venues/v3.ts` | V3 discovery, slot0/liquidity/balances, Quoter V1 or V2-struct calls |
| `bot/src/venues/registry.ts` | one adapter per (market, venue); capped parallel discovery |
| `bot/src/scanner.ts` | per-market ranking, exact quoting, sizing, global P&L ranking |
| `bot/src/format.ts` | market-aware tables, USD/bps formatting, JSON |
| `bot/src/index.ts` | CLI: one-shot, watch, historical block/range, JSON |
| `scripts/screen-markets.mjs` | one-off token/pool/Aave diligence screen (`npm run screen:markets`) |
| `scripts/probe-venues.mjs` | V3 factory/quoter verification + pool/TVL/quote probe (`npm run probe:venues`) |
| `scripts/dense-scan.ts` | paced dense historical scan logging every positive-gross pair (`npm run scan:dense`) |

### Scan flow (one block)

1. **Discovery** (startup): for each (market, venue) pair, find the market's
   pools via the venue factory. One adapter exists per pair; discovery is capped
   at 6 concurrent adapters to avoid free-tier RPC bursts. Pools with no
   code/liquidity are dropped.
2. **Round 1 — state + system values** (one Multicall3 call):
   - Aave ETH oracle price (8 decimals)
   - Aave flash-loan premium (`FLASHLOAN_PREMIUM_TOTAL`, confirmed 5 bps)
   - V2 reserves (`getReserves`)
   - V3 `slot0`, `liquidity`, and both token balances (for TVL)
3. **Prefilter:** compute each pool's spot price, filter by TVL ($10k floor),
   rank ordered pairs **within each market** by `spot spread − both pool fees`
   (`edgeBps`). Keep the top N (default 4) per market.
4. **Round 2 — leg-1 quotes** (one Multicall3 call): exact quoter quotes for
   USDC → base on V3 buy pools, for every size in the grid. Uniswap uses Quoter
   V1 flat args; SushiSwap/PancakeSwap V3 use QuoterV2 struct params
   (`quoterKind` in config). V2 quotes are local.
5. **Round 3 — leg-2 quotes** (one Multicall3 call): for each leg-1 output, exact
   base → USDC quotes on V3 sell pools. V2 quotes are local.
6. **Accounting:** for each pair/size, subtract Aave premium, gas, L1 data fee,
   and a 10 bps slippage buffer from gross output. Measure price impact against
   spot. Reject candidates above 300 bps impact or below the profit threshold.
   Keep the best net size per ordered pair, then rank all markets globally.

Size grid: `$10, 25, 50, 100, 200, 400` (configurable with `--sizes`). Loan/quote
asset: native USDC (6 decimals). Enabled base assets: WETH (18), GMX (18),
ARB (18), WBTC (8).

### Multi-venue design

- Every DEX implements a common `Venue` interface: discovery, `stateTasks()`,
  `isReady()`, `quoteLocal()` / `quoteCall()`, `decodeQuote()`, `spotOutput()`,
  `spotPriceUsd()`, `tvlUsd()`.
- A registry creates one adapter per `(market, venue)` from the enabled whitelist;
  the scanner evaluates all ordered venue pairs **within each market**.
- Enabled markets: WETH/USDC, GMX/USDC, ARB/USDC, WBTC/USDC. Six venue types
  (Uniswap V3/V2, SushiSwap V3/V2, PancakeSwap V3, Camelot V2) produce 22
  non-empty adapters and 51 discovered pools; 16 pools pass the $10k TVL floor.
- A V3 pool with `liquidity == 0` is never ready: its sqrt price can be extreme
  garbage that fakes a huge spot/TVL (found live on Pancake WBTC 0.25%).
- Execution starts with the best **2-leg cycle** (buy on A, sell on B). Three-leg
  / triangular cycles come later and must include the extra gas and fees in sizing.
- Adding a venue = new adapter + verified addresses + tests; core scanner and
  executor stay unchanged. Only whitelisted tokens and venues are enabled.

### Opportunity math

For a two-venue, single-hop cycle:

```
gross  = output(venueB, input(venueA, amount)) - amount
costs  = aavePremium + gasUSD + l1DataFee + slippageBuffer + embeddedDexFees
net    = gross - costs
```

- V2: closed-form constant-product math (30 bps fee), validated against routers.
- V3: Quoter V1 exact quotes; concentrated liquidity handled on-chain.
- Emit a candidate only when `net > minProfitUSD` and impact is within limits.

### Sizing and impact (M2.5 finding)

`gross` is quoted after DEX fees. `costs` includes the 5 bps Aave premium and the
10 bps slippage buffer, both **proportional** to notional; only gas and the L1
data fee are fixed. At $10 the fixed costs dominate (~35 bps total hurdle); at
$5k the hurdle is ~15 bps, but price impact on current pools adds 20–3,500 bps.

Measured at block `532610941` across $10–$10,000, the deep routes bottomed out
at **~$100–$400**. For example, WETH 0.05% → 0.3% netted -35.9 bps at $100,
-35.6 bps at $400, -37.6 bps at $1k and -54.0 bps at $5k; WBTC 0.05% → 0.3%
moved from -29.7 bps at $100 to -56.8 bps at $5k. A 4 bps gross edge cannot be
rescued by size because 15 bps of costs scale with it. Conclusion: keep the
default ladder small; add **adaptive sizing** in M3 (probe at $100, expand to
$1k/$5k/$10k only when the gross edge justifies it) and deeper low-fee venues
before large-size execution. Confirmed at block `532620639` with a 50-snapshot
per-size history (`$100/$1k/$5k/$10k`): zero positive-gross quotes in all four
markets at any size. A denser 2,000-scan run (step 50 over 100k blocks, all six
venues) found 21 positive-gross events — every one at $10, best +15.93 bps
(ARB), all net-negative; that ARB block is -321 bps gross already at $100.
New-venue size curves at block `532634793` show the same shape: ~$100–$400
optimum, $5k worse everywhere.

### M2.5 — multi-market implementation (complete)

1. Replaced `MARKET` with a `MARKETS` registry: `{ id, base, quote, loan }`.
   Native USDC remains the loan/quote asset for every market.
2. Made price/TVL math decimal-generic (USDC 6, WBTC 8, others 18); the same
   adapters handle every market.
3. Discovery runs per `(market, venue)` with a concurrency cap; the scanner keeps
   the top 4 spot pairs per market and ranks final results globally by net USD.
4. Historical-screened each market; dropped dead/thin ones. Final whitelist:
   WETH/USDC, GMX/USDC, ARB/USDC, WBTC/USDC.
5. Token whitelist: only verified, standard ERC-20s with at least two executable
   pools above the $10k TVL floor. No fee-on-transfer, rebasing, or long-tail
   memecoins.

Dropped after the screen: PENDLE (one usable pool), GRAIL (~$24 max TVL), MAGIC
(≤$5), RDNT (≤$16), LINK (one pool above $10k). See `docs/ADDRESSES.md` for the
full table and source links.

### Simulation

- `scripts/simulate-route.ts` forks Arbitrum at `FORK_BLOCK` (or latest), funds a
  Hardhat account by impersonating Aave's aUSDC reserve, and executes the exact
  two swaps for the scanner's global best market through the real routers. It
  compares actual output to scanner quotes.
- Validated at block `532614875`: base out and USDC out matched within **0 bps**
  (WETH/USDC, $10); re-validated at block `532636035` on a PancakeSwap leg.
- `scripts/fork-flashloan-test.ts` (`npm run test:fork`): full real-Aave loan
  through the deployed executor. Losing cycle reverts `InsufficientProfit`;
  after a 0.5 WETH whale dump into the UniV3 0.01% pool, a $1,000 loan
  (buy 0.01% → sell 0.05%) succeeds and retains profit. Fork-local only.
- Full `requestFlashLoan` simulation is blocked until M3 implements
  `_executeStrategy`; the fork route test validates the quote engine meanwhile.

### Submission

- M4: public RPC, sequential nonce management, EIP-1559 fees, gas cap.
- Never blindly retry a reverted transaction; re-simulate first.
- Private orderflow (Flashbots-style) is not directly available on Arbitrum;
  evaluate options in M5.

## 4. Security & threat model

| Threat | Mitigation |
|---|---|
| Smart contract bug | minimal surface, tests, no upgradeability, no funds at rest |
| Key compromise | dedicated hot wallet, gas only, `.env` gitignored |
| MEV / sandwich | min profit + slippage caps + fast submission; losses bounded by revert |
| Stale or lying RPC | cross-check state, simulate on a fresh block, RPC fallback |
| Reentrancy | only pool can call callback, `nonReentrant`, no arbitrary calls |
| Malicious tokens | strict whitelist; verify standard ERC-20 behaviour before enabling |
| DoS / RPC outage | timeouts, fallback provider, kill switch |

## 5. Configuration

- `.env` (gitignored): RPC URLs + dedicated hot wallet key (M4).
- Networks in `hardhat.config.ts`: `arbitrumOne`, `arbitrumSepolia`, simulated
  `hardhatArbitrum` fork (reads `ARBITRUM_RPC_URL`, optional `FORK_BLOCK`).
- Verified addresses live in `bot/src/config.ts`; source + on-chain checks are
  recorded in `docs/ADDRESSES.md`. Never hardcode addresses inline in strategy code.
- Costs: 350k gas estimate, $0.01 L1 data buffer, 10 bps slippage, 300 bps max impact.

## 6. Testing strategy

| Layer | Tool | Scope |
|---|---|---|
| Unit | Solidity `.t.sol` + forge-std | access control, math, guards |
| Integration | `test/*.ts` (`node:test` + viem) | deploy → loan → repay, atomicity |
| Bot unit | `bot/test/*.test.ts` | V2/V3 math, costs, cross-market ranking |
| Quote validation | `scripts/validate-v2-quotes.mjs` | local V2 math vs real routers |
| Market screen | `scripts/screen-markets.mjs` | token/Aave/pool/TVL diligence |
| Fork | Hardhat fork of Arbitrum | real pool state, router execution |
| Dry-run | bot `--dry-run` (M3) | live data, no transaction |
| Live smoke | M4 | tiny size, capped gas |

Current checks:
- 10/10 Solidity/integration contract tests passing (M1 mechanics + M3
  strategy/guards, incl. mixed V2→V3 route and pause/rescue);
- 21/21 bot tests passing, including 8-decimal WBTC, cross-market isolation,
  both quoter encodings, the zero-liquidity pool trap, and executor-params
  round-trip;
- local V2 outputs match Uniswap V2 / Sushi / Camelot routers exactly;
- fork route matches scanner quotes within 0 bps;
- discovery finds 51 pools across 22 adapters; 16 pass the $10k floor.
- Rate limits: discovery is concurrency-capped (6) and dense historical scans
  pace requests (`scan:dense`, 300 ms default) — Alchemy free tier returns 429
  CU/s errors under sustained parallel load.

## 7. Repo map

```
contracts/            Solidity sources
  FlashArbExecutor.sol
  interfaces/IFlashLoan.sol
  mocks/              test-only contracts
test/                 TypeScript integration tests (node:test + viem)
bot/                  off-chain bot
  src/                config, scanner, venues, math, costs, CLI
  test/               bot unit tests
scripts/              RPC checks, address verification, market/venue screens, dense scan, quote/fork validation
docs/                 PLAN.md, ARCHITECTURE.md, ADDRESSES.md, SETUP.md, LATENCY.md
hardhat.config.ts     networks + compiler + Arbitrum fork
```

## 8. Continuation guide (for another agent)

1. Read `docs/PLAN.md` → "Current state / handoff" and "Next actions".
2. Run: `npm install`, `npx hardhat build`, `npx hardhat test`,
   `npx tsc --noEmit`, `npm run test:bot`.
3. Follow the hard rules in `PLAN.md` §2. Mainnet needs explicit user approval.
4. When architecture changes, update this file; when status changes, update `PLAN.md`.
5. Keep `AGENTS.md` accurate (commands, rules, current milestone).
