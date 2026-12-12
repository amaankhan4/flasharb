# FlashArb — Architecture

**Status:** M1 (local mechanics). Update this file whenever the design changes.

## 1. Overview

Two layers:

- **On-chain:** `FlashArbExecutor` (Solidity) borrows, executes the strategy,
  and repays — all in one transaction.
- **Off-chain:** a TypeScript bot finds opportunities, sizes them, simulates,
  and submits transactions.

```
┌──────────────┐   1. read pools     ┌──────────────┐
│  DEX pools   │◄────────────────────│   Scanner    │
└──────────────┘                     └──────┬───────┘
                                            │ 2. candidate + size
                                     ┌──────▼───────┐
                                     │  Simulator   │  (local fork / eth_call)
                                     └──────┬───────┘
                                            │ 3. profitable only
                                     ┌──────▼───────┐
                                     │  Submitter   │──► RPC ──► Arbitrum
                                     └──────┬───────┘
                                            │ 4. requestFlashLoan
┌────────────────────────────────────┐      │
│ FlashArbExecutor (on-chain)        │◄─────┘
│  Aave.flashLoanSimple              │
│   → executeOperation               │
│     → strategy: swaps on DEX A/B   │
│     → approve amount + premium     │
│     → pool pulls repayment         │
│  profit remains → owner withdraws  │
└────────────────────────────────────┘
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
- **Strategy in the executor for M2.** Split into strategy modules only if needed.
- **Exact allowances**, set per transaction; never infinite approvals.
- Minimal `IERC20` today. Consider OpenZeppelin `SafeERC20` before mainnet or
  when supporting non-standard tokens. USDC on Arbitrum is standard, but be defensive.

## 3. Off-chain bot (M2+)

### Planned modules

| Module | Responsibility |
|---|---|
| `bot/src/venues/` | venue adapters + registry (Uniswap V3, Camelot, Sushi, ...) |
| `bot/src/config.ts` | env, chain config, verified addresses, thresholds |
| `bot/src/pools.ts` | pool metadata and state readers (reserves, sqrtPriceX96, tick) |
| `bot/src/scanner.ts` | poll prices, detect spreads, emit candidates |
| `bot/src/sizing.ts` | optimal amount given fees, slippage, liquidity |
| `bot/src/simulate.ts` | fork/eth_call simulation + profit accounting |
| `bot/src/submit.ts` | nonce/gas management, submit, parse receipt |
| `bot/src/logger.ts` | structured JSON logs + P&L ledger |
| `bot/src/index.ts` | wiring + CLI (`--dry-run`, `--once`, `--min-profit`) |

### Multi-venue design (N venues)

- Every DEX implements a common `VenueAdapter` interface: pool discovery,
  `readState()`, `quote(amountIn, path)`, `encodeSwap(...)`.
- A registry loads the **enabled whitelist** from config; the scanner evaluates
  all venue pairs (and later multi-hop cycles) for spreads.
- Execution starts with the best **2-leg cycle** (buy on A, sell on B). Three-leg
  / triangular cycles come later and must include the extra gas and fees in sizing.
- Adding a venue = new adapter + verified addresses + tests; core scanner and
  executor stay unchanged. Only whitelisted tokens and venues are enabled.

### Opportunity math (initial)

For a two-venue, single-hop cycle:

```
gross  = output(venueB, input(venueA, amount)) - amount
costs  = aavePremium + gasUSD + slippageBuffer + embeddedDexFees
net    = gross - costs
```

- Start with V2 constant-product pools (closed-form optimal size).
- For V3 concentrated liquidity: simulate a few size steps, then optimize.
- Emit a candidate only when `net > minProfitUSD`.

### Simulation

- Preferred: local fork of Arbitrum at the latest block; impersonate the owner;
  run the exact `requestFlashLoan` calldata; measure balances.
- Fallback: `eth_call` (limited — cannot fully simulate state changes).
- Always simulate with the **same calldata** that would be submitted.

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
| Malicious tokens | whitelist tokens (USDC, WETH, ARB, ...) |
| DoS / RPC outage | timeouts, fallback provider, kill switch |

## 5. Configuration

- `.env` (gitignored): RPC URLs + dedicated hot wallet key.
- Networks in `hardhat.config.ts`: `arbitrumOne`, `arbitrumSepolia`, simulated chains.
- Addresses are **not hardcoded** yet. M2 must verify from official docs and
  record them in `docs/ADDRESSES.md` with source link + date:
  - Aave V3 Pool (Arbitrum One)
  - Uniswap V3 SwapRouter / QuoterV2 / Factory
  - second DEX router/factory
  - USDC, WETH, ARB token addresses

## 6. Testing strategy

| Layer | Tool | Scope |
|---|---|---|
| Unit | Solidity `.t.sol` + forge-std | access control, math, guards |
| Integration | `test/*.ts` (`node:test` + viem) | deploy → loan → repay, atomicity |
| Fork | Hardhat fork of Arbitrum | real Aave/DEX state, full arb |
| Dry-run | bot `--dry-run` | live data, no transaction |
| Live smoke | M4 | tiny size, capped gas |

Current M1 tests (mocks, no network):
- repayment succeeds when premium is covered;
- full revert when repayment is impossible;
- only owner can request;
- callbacks from anyone but the pool are rejected.

## 7. Repo map

```
contracts/            Solidity sources
  FlashArbExecutor.sol
  interfaces/IFlashLoan.sol
  mocks/              test-only contracts
test/                 TypeScript integration tests (node:test + viem)
bot/                  off-chain bot (M2+)
docs/                 PLAN.md, ARCHITECTURE.md, ADDRESSES.md
hardhat.config.ts     networks + compiler
```

## 8. Continuation guide (for another agent)

1. Read `docs/PLAN.md` → "Current state / handoff" and "Next actions".
2. Run: `npm install`, `npx hardhat build`, `npx hardhat test`, `npx tsc --noEmit`.
3. Follow the hard rules in `PLAN.md` §2. Mainnet needs explicit user approval.
4. When architecture changes, update this file; when status changes, update `PLAN.md`.
5. Keep `AGENTS.md` accurate (commands, rules, current milestone).
