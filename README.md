# FlashArb

Flash-loan arbitrage bot for **Arbitrum** — Aave V3 loans + DEX swaps, built with
Solidity, Hardhat 3, TypeScript and viem.

> **Status: M2.5 (multi-market read-only scanner + fork validation).** Contracts
> and local tests exist; the scanner reads live Arbitrum across four markets and
> simulates the best route on a fork. Nothing is deployed and no transaction has
> been sent. No profit is promised — the goal is a simulated-to-be-profitable
> pipeline with risk capped at a dedicated gas wallet.

## Docs

- [`docs/PLAN.md`](docs/PLAN.md) — roadmap, status, decisions, next actions **(read first)**
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — system design, invariants, threat model
- [`docs/SETUP.md`](docs/SETUP.md) — RPC, environment and wallet setup
- [`docs/ADDRESSES.md`](docs/ADDRESSES.md) — verified external addresses
- [`docs/LATENCY.md`](docs/LATENCY.md) — RPC latency measurements and optimization plan

## Stack

| Layer | Tech |
|---|---|
| Contracts | Solidity 0.8.39, Hardhat 3 |
| Bot | TypeScript (ESM), viem, Node 24 |
| Tests | `node:test` + viem, mocks |
| Chain | Arbitrum One / Arbitrum Sepolia |
| Loan venue | Aave V3 (`flashLoanSimple`, 0.05% fee) |

## Quick start

```powershell
npm install
npx hardhat build
npx hardhat test
npx tsc --noEmit
npm run test:bot
npm run scan
npm run screen:markets
```

`npm run scan` reads live Arbitrum across WETH/USDC, GMX/USDC, ARB/USDC and
WBTC/USDC, then prints pools, exact quotes, costs and net P&L. It needs
`ARBITRUM_RPC_URL` in `.env`, but **no wallet key**. `npm run screen:markets`
re-checks token metadata, Aave status, pool TVLs and $10 probe quotes. See
[`docs/SETUP.md`](docs/SETUP.md) for watch/historical modes and fork simulation.

## M1 scope

`FlashArbExecutor` implements the Aave V3 receiver callback:

1. owner requests a flash loan,
2. pool sends funds and calls `executeOperation`,
3. strategy runs (empty in M1 — premium is pre-funded in tests),
4. executor approves `amount + premium`,
5. pool pulls repayment; any failure reverts the whole transaction.

Tests prove the success path, the atomic revert path, access control and callback origin.

## M2 scope

- Multi-venue scanner: Uniswap V3, Uniswap V2, SushiSwap V3, SushiSwap V2,
  PancakeSwap V3, Camelot V2.
- Exact quotes: V2 constant-product locally, V3 via Quoter V1 through Multicall3.
- Size grid + full cost accounting: Aave premium, gas, L1 data fee, slippage.
- Read-only CLI: live, watch, historical block/range, JSON.
- Fork route simulation through the real routers; quotes matched execution to 0 bps.
- Historical WETH/USDC sampling found no net-positive window — the market is
  efficient. M2.5 adds Arbitrum-native markets before on-chain execution (M3).

## M2.5 scope

- Four markets scanned and ranked globally by net USD: **WETH/USDC, GMX/USDC,
  ARB/USDC, WBTC/USDC**. Native USDC is the loan and quote asset for all four.
- Tier B screen (`npm run screen:markets`) dropped PENDLE (one usable pool),
  GRAIL/MAGIC/RDNT (dead/thin); ARB and WBTC supply the second deep leg.
- Decimal-generic math (WBTC 8 decimals); $10,000 pool TVL floor.
- 51 pools discovered across 22 (market, venue) adapters; 16 pass the floor.
- SushiSwap V3 + PancakeSwap V3 added post-M2.5 (QuoterV2-struct encoding);
  zero-liquidity pool trap fixed; dense paced sampling via `npm run scan:dense`.
- 50-sample historical screen: zero net-positive candidates in any market.
- Large-size test ($1k–$10k): deep routes bottom out at ~$100–$400; $5k loses to
  price impact. See `docs/ARCHITECTURE.md` §3 "Sizing and impact".

## Safety rules

- Never commit `.env` or private keys.
- Never deploy to mainnet without explicit user approval.
- Simulate every transaction before sending.
- Executor holds no funds at rest; dedicated gas wallet only.
- Roadmap and budget: see `docs/PLAN.md`.

## Disclaimer

Experimental software. Flash-loan arbitrage is extremely competitive; expect to
spend the gas budget while learning. Nothing here is financial advice.
