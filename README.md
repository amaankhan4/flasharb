# ⚡ FlashArb

**Flash-loan arbitrage bot for Arbitrum** — a Solidity executor (Aave V3) plus a
TypeScript scanner (viem) that finds two-leg DEX cycles, exact-quotes them, and
only ever executes when the cycle is simulated profitable after *all* costs.

![Solidity](https://img.shields.io/badge/Solidity-0.8.39-363636?logo=solidity)
![Hardhat](https://img.shields.io/badge/Hardhat-3-000000?logo=hardhat)
![TypeScript](https://img.shields.io/badge/TypeScript-ESM%20%7C%20viem-3178C6?logo=typescript)
![Network](https://img.shields.io/badge/Arbitrum-One%20%7C%20Sepolia-28A0F0)
![Tests](https://img.shields.io/badge/tests-31%20passing-brightgreen)

> **Status: M3 complete — live trading intentionally not started.**
> The full pipeline works (scan → exact quote → simulate → atomic flip-or-revert),
> but extensive measurement found **no profitable opportunities** on current
> venues at any size. M4 (tiny live run) is gated on new evidence and explicit
> approval. This repo is as much a *measurement study* as a bot — see
> [Findings](#-findings) and [Challenges](#-challenges--lessons-learned).

---

## 📊 Status

| Milestone | Scope | State |
|---|---|---|
| **M1** | Flash-loan mechanics (borrow/repay/atomicity) | ✅ complete |
| **M2** | Multi-venue scanner, exact quotes, cost model, fork validation | ✅ complete |
| **M2.5** | Arbitrum-native markets (WETH, GMX, ARB, WBTC) | ✅ complete |
| **M2.6** | SushiSwap V3 + PancakeSwap V3 venues, dense sampling tooling | ✅ complete |
| **M3** | On-chain strategy: two-leg swaps, `minProfit`/deadline/pause, full fork test | ✅ complete |
| **M4** | Tiny live run (≤ $50 gas wallet) | ⏸️ blocked — needs evidence + approval |
| **M5** | Iterate: more venues, triangular routes, latency | 🔭 optional |

**Tests:** 10/10 contract tests · 21/21 bot unit tests · fork quotes match
execution to **0 bps** · full flash-loan fork test green (`npm run test:fork`).

---

## 🏗️ Architecture

```
┌──────────────┐  1. discover + read pools   ┌──────────────┐
│  DEX pools   │◄────────────────────────────│   Scanner    │  6 venue types
└──────────────┘                             └──────┬───────┘  51 pools · 4 markets
                                                    │ 2. candidate + size
                                             ┌──────▼───────┐
                                             │  Simulator   │  fork / eth_call
                                             └──────┬───────┘
                                                    │ 3. profitable only
                                             ┌──────▼───────┐
                                             │  Submitter   │──► RPC ──► Arbitrum
                                             └──────┬───────┘        (M4)
┌──────────────────────────────────────────┐        │
│ FlashArbExecutor (on-chain)              │◄───────┘
│  Aave.flashLoanSimple                    │
│   → executeOperation                     │
│     → buy base on DEX A                 │
│     → sell base on DEX B                │
│     → revert unless out ≥ in+fee+minProfit│
│     → approve amount+premium → pool pulls│
└──────────────────────────────────────────┘
```

- **Scanner** (`bot/`): discovers pools across Uniswap V3/V2, SushiSwap V3/V2,
  PancakeSwap V3 and Camelot V2 for WETH/GMX/ARB/WBTC vs native USDC. Reads all
  pool state in **3 Multicall3 round-trips**, pre-filters by spot spread per
  market, then exact-quotes the top pairs (V2 math locally, V3 via quoters).
  Full P&L accounting: DEX fees (in-quote), Aave premium, gas + L1 data fee,
  slippage buffer, price impact.
- **Executor** (`contracts/`): owner-only, non-reentrant Aave receiver.
  Strategy params (routers/fees/`minProfit`/deadline) are abi-encoded by the
  bot (`bot/src/executor-params.ts`). Exact per-swap approvals, output measured
  by balance delta, atomic revert below the profit floor. Holds **no funds at
  rest**; pause switch + rescue included.

---

## 🚀 Quick start

```powershell
npm install
npx hardhat build
npx hardhat test        # 10/10 contract tests
npm run test:bot        # 21/21 bot tests
npm run scan            # live multi-market scan (read-only, no key needed)
npm run test:fork       # full flash-loan test on an Arbitrum fork
```

`npm run scan` needs `ARBITRUM_RPC_URL` in `.env` (see
[`docs/SETUP.md`](docs/SETUP.md)) but **no wallet key**.
More tools: `npm run verify:addresses`, `npm run probe:venues`,
`npm run screen:markets`, `npm run scan:dense`, `npm run simulate:route`.

---

## 🔍 Findings

The bot works. The opportunities don't — at least not yet. Everything below is
measured on live Arbitrum state, not assumed:

- **2,000 dense snapshots** (every ~12 s over ~7 h, 6 venues, 4 markets):
  **0 net-positive candidates.** 21 positive-gross moments, *all* at $10,
  best +15.93 bps (ARB) — every one still lost money after costs.
- **Size doesn't rescue spreads.** The Aave premium (5 bps) and slippage
  buffer (10 bps) scale with notional; only gas (~$0.02) amortizes. Measured
  optimum is **$100–$400**; at $5k–$10k price impact (50–7,000 bps depending on
  pool) swamps everything.
- **Tier B natives are mostly dead markets.** GMX has two real pools; PENDLE
  has one usable venue; GRAIL/MAGIC/RDNT pools are ≤ $24 TVL. ARB/WBTC supply
  the actual depth.
- **Quotes are exact.** V2 local math matches all three routers to 0 bps;
  fork execution matches scanner quotes to 0 bps — including a full
  `requestFlashLoan` cycle on a fork (retained $9.35 profit on a $1,000 loan
  after a fork-local whale dislocation; losing cycles revert atomically).

In short: **the machinery is validated end-to-end; the 2026 Arbitrum market
structure offers no two-leg spread worth taking.** M4 stays gated until that
changes.

---

## 🧗 Challenges & lessons learned

Real problems encountered, in the order they bit:

1. **No edge at any size.** The core finding: major-pair spreads on Arbitrum
   sit at 0–3 bps most of the time, while the cost hurdle is ~15 bps at large
   size and ~35 bps at $10. "Just trade bigger" fails twice — proportional
   costs don't amortize, and price impact explodes past ~$400.
2. **Zero-liquidity pools lie.** A PancakeSwap pool with `liquidity = 0` but a
   garbage `sqrtPriceX96` produced astronomical spot prices, fake TVL over
   the safety floor, and a fake "candidate" with absurd profit in a live
   scan. Fix: zero-liquidity pools are never marked ready (regression test
   included). *Never trust a pool price without checking active liquidity.*
3. **Quoter dialects.** Uniswap Quoter V1 takes flat args; SushiSwap/PancakeSwap
   V3 quoters take a **struct** with `amountIn` *before* `fee`, and return four
   words. Copy-pasting the V1 adapter silently reverted every quote. Wedged
   behind a `quoterKind` config flag + encoding unit tests.
4. **SushiSwap V3 has no standalone router** in its deployment table (routing
   goes through their aggregator), so fork simulation can't execute a
   sushi-v3 leg yet. Scanner quoting works; execution routing is a known gap.
5. **RPC rate limits are a design constraint.** Alchemy free tier returns 429
   (compute-units/sec) under discovery bursts and dense historical scans.
   Mitigations: 6-way discovery cap, paced dense scans (300 ms), one
   long-lived client, Multicall3 everywhere (3 RPC round-trips per scan).
6. **Fork gas lies.** Hardhat's fork reports a fixed 1 gwei gas price;
   realistic costings need the block's `baseFeePerGas` override.
7. **Windows toolchain quirks.** Hardhat 3 is ESM-only (`.ts` import
   extensions everywhere), `viem/chains` costs ~3 s of startup under `tsx`
   (so the CLI checks `eth_chainId` itself), and viem keep-alive sockets hang
   CLI exit (`process.exit` after one-shot scans).
8. **Thin-pool mirages.** Headline TVL ≠ executable depth: concentrated-liquidity
   ranges near the current tick can be near-empty (the fork test's 0.5 WETH
   "whale" moved price ~1%; 25 WETH moved it ~97%). Impact must be measured
   per-size from exact quotes, never inferred from TVL.

---

## 🛡️ Safety model

- **Simulate before sending** — every candidate is quote-checked off-chain and
  the executor reverts below `minProfit`; a failed attempt costs gas only.
- **No funds at rest** in the executor; owner-only entry, pool-only callback,
  non-reentrant; pause switch; rescue only while no loan is active.
- **Dedicated gas wallet only** (≤ $50 planned), never the main wallet.
- **Mainnet is gated**: deploy script refuses live networks without
  `DEPLOY_CONFIRM=yes`; nothing has ever been sent to mainnet from this project.
- Every external address is verified from official docs **and** on-chain
  (`npm run verify:addresses`), recorded in `docs/ADDRESSES.md`.

---

## 📚 Docs

- [`docs/PLAN.md`](docs/PLAN.md) — roadmap, status, decisions, next actions **(read first)**
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — design, scanner flow, sizing analysis
- [`docs/ADDRESSES.md`](docs/ADDRESSES.md) — verified contracts, pool screen results
- [`docs/SETUP.md`](docs/SETUP.md) — RPC/env/wallet setup and every command
- [`docs/LATENCY.md`](docs/LATENCY.md) — RPC latency measurements (Alchemy p50 ~102 ms)

## 🗂️ Repo map

```
contracts/        FlashArbExecutor, router interfaces, mocks
test/             Hardhat integration tests (M1 + M3 strategy)
bot/              TypeScript scanner (venues, math, costs, CLI, params encoder)
scripts/          RPC checks, address/venue screens, dense scan, fork tests, deploy
docs/             PLAN / ARCHITECTURE / ADDRESSES / SETUP / LATENCY
hardhat.config.ts Arbitrum + fork networks
```

## 🔭 Roadmap

- **M4 (gated):** tiny live run with submitter (simulate-before-send, gas caps,
  P&L ledger) — only if a profitable window is actually detected.
- **M5 candidates:** Ramses venue adapter, triangular (3-leg) routes, USDT
  pairs, Sushi V3 aggregator routing, paid low-latency RPC.
- **Separate research:** delta-neutral funding/basis scanner + backtester
  (`npm run funding:scan`, see [`docs/FUNDING.md`](docs/FUNDING.md)) — paper
  mode; majors currently below the fee hurdle, edge needs ≥ $1–2k capital.

## 📄 License

MIT — see [`LICENSE`](LICENSE).

## ⚠️ Disclaimer

Experimental software built for learning. Flash-loan arbitrage is extremely
competitive; most public two-leg spreads are already taken by faster bots.
Nothing here is financial advice, and no profit is promised.
