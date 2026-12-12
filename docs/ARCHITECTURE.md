# FlashArb — Architecture

**Status:** M2 complete (read-only scanner + fork route validation). M2.5 adds
Arbitrum-native markets. Update this file whenever the design changes.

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
| `contracts/FlashArbExecutor.sol` | Aave V3 receiver; owner-only entry; non-reentrant; rescue |
| `contracts/interfaces/IFlashLoan.sol` | Minimal `IERC20`, `IAavePool`, `IFlashLoanReceiver` |
| `contracts/mocks/MockERC20.sol` | Test token with open minting (never for production) |
| `contracts/mocks/MockAavePool.sol` | Test pool enforcing same-tx repayment |

### Aave `flashLoanSimple` flow

1. Owner calls `requestFlashLoan(asset, amount, params)`.
2. Executor calls `pool.flashLoanSimple(address(this), asset, amount, params, 0)`.
3. Aave transfers `amount` to the executor and calls
   `executeOperation(asset, amount, premium, initiator = executor, params)`.
4. `_executeStrategy` performs swaps; it must leave at least
   `amount + premium` of `asset` on the executor.
5. Executor approves `amount + premium` to the pool.
6. Aave pulls repayment via `transferFrom`.
7. Leftover tokens are profit. The owner withdraws them (`rescue` today;
   a dedicated `withdrawProfit` can be added in M3).

### Invariants

- Callback: `msg.sender == pool` and `initiator == address(this)`.
- No funds retained between transactions (tests assert executor balance = 0).
- `requestFlashLoan` is `onlyOwner` + `nonReentrant`.
- `rescue` is disabled while a loan is active.
- M3 adds `minProfit` (revert below threshold), deadline, and pause.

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
| `bot/src/config.ts` | verified addresses, venues, fee tiers, costs, scan defaults |
| `bot/src/types.ts` | `Token`, `Market`, `PoolRef`, `PoolMetrics`, `PairResult`, `ScanResult` |
| `bot/src/abis.ts` | minimal ABIs (ERC-20, V2, V3, Quoter, Multicall3, Aave) |
| `bot/src/multicall.ts` | Multicall3 `aggregate3` batching + decode-task runner |
| `bot/src/math.ts` | V2 output, spot output, impact, USD/gas conversion |
| `bot/src/costs.ts` | premium + gas + L1 + slippage accounting |
| `bot/src/venues/types.ts` | shared `Venue` interface |
| `bot/src/venues/v2.ts` | V2 discovery, reserves, local constant-product quotes |
| `bot/src/venues/v3.ts` | V3 discovery, slot0/liquidity/balances, Quoter V1 calls |
| `bot/src/venues/registry.ts` | parallel venue discovery |
| `bot/src/scanner.ts` | ranking, exact quoting, sizing, P&L, candidates |
| `bot/src/format.ts` | tables, USD/bps formatting, JSON |
| `bot/src/index.ts` | CLI: one-shot, watch, historical block/range, JSON |

### Scan flow (one block)

1. **Discovery** (startup): for each venue, find the market's pools via its
   factory. Venues are discovered in parallel. Pools with no code/liquidity are
   dropped.
2. **Round 1 — state + system values** (one Multicall3 call):
   - Aave ETH oracle price (8 decimals)
   - Aave flash-loan premium (`FLASHLOAN_PREMIUM_TOTAL`, confirmed 5 bps)
   - V2 reserves (`getReserves`)
   - V3 `slot0`, `liquidity`, and both token balances (for TVL)
3. **Prefilter:** compute each pool's spot price, filter by TVL, rank ordered
   pairs by `spot spread − both pool fees` (`edgeBps`). Keep the top N (default 6).
4. **Round 2 — leg-1 quotes** (one Multicall3 call): exact `Quoter V1` quotes for
   USDC → base on V3 buy pools, for every size in the grid. V2 quotes are local.
5. **Round 3 — leg-2 quotes** (one Multicall3 call): for each leg-1 output, exact
   base → USDC quotes on V3 sell pools. V2 quotes are local.
6. **Accounting:** for each pair/size, subtract Aave premium, gas, L1 data fee,
   and a 10 bps slippage buffer from gross output. Measure price impact against
   spot. Reject candidates above 300 bps impact or below the profit threshold.

Size grid: `$10, 25, 50, 100, 200, 400` (configurable). Loan/quote asset: native
USDC (6 decimals). Base asset today: WETH (18 decimals).

### Multi-venue design

- Every DEX implements a common `Venue` interface: discovery, `stateTasks()`,
  `isReady()`, `quoteLocal()` / `quoteCall()`, `decodeQuote()`, `spotOutput()`,
  `spotWethPriceUsd()`, `tvlUsd()`.
- A registry loads the enabled whitelist from config; the scanner evaluates all
  ordered venue pairs for the market.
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

### M2.5 — multi-market plan

The scanner is currently single-market (WETH/USDC). To add Arbitrum natives:

1. Replace `MARKET` with a `MARKETS` registry: `{ id, base, quote, loan }`.
   Keep native USDC as the loan/quote asset for every market.
2. Make math decimal-generic. Today `usdToUsdc` assumes 6 decimals and
   `usdcPerWeth*` assumes 18/6. Pass `base.decimals` / `quote.decimals` instead.
3. Discover pools for each market; share the same venue adapters and Multicall3
   rounds. Scan cost grows linearly with pool count, so keep the whitelist small.
4. Rank opportunities across all markets by net USD. One flash loan per attempt.
5. Historical-scan each market before enabling it; drop dead or thin markets.
6. Token whitelist: only verified, standard ERC-20s with two executable pools.
   No fee-on-transfer, rebasing, or long-tail memecoins.

Candidate Tier B markets (to verify, not yet enabled): GMX, PENDLE, GRAIL, MAGIC,
RDNT. Token addresses must come from official docs and be checked on-chain.

### Simulation

- `scripts/simulate-route.ts` forks Arbitrum at `FORK_BLOCK` (or latest), funds a
  Hardhat account by impersonating Aave's aUSDC reserve, and executes the exact
  two swaps through the real routers. It compares actual output to scanner quotes.
- Validated at block `532602587`: WETH out and USDC out matched within 0 bps.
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
| Bot unit | `bot/test/*.test.ts` | V2 math, costs, pair ranking |
| Quote validation | `scripts/validate-v2-quotes.mjs` | local V2 math vs real routers |
| Fork | Hardhat fork of Arbitrum | real pool state, router execution |
| Dry-run | bot `--dry-run` (M3) | live data, no transaction |
| Live smoke | M4 | tiny size, capped gas |

Current checks:
- 4/4 Solidity/integration contract tests passing;
- 11/11 bot tests passing;
- local V2 outputs match Uniswap V2 / Sushi / Camelot routers exactly;
- fork route matches scanner quotes within 0 bps.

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
scripts/              RPC checks, address verification, quote/fork validation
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
