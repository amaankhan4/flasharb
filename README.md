# FlashArb

Flash-loan arbitrage bot for **Arbitrum** — Aave V3 loans + DEX swaps, built with
Solidity, Hardhat 3, TypeScript and viem.

> **Status: M1 (mechanics).** Contracts and local tests exist; not yet deployed
> anywhere. No profit is promised — the goal is a simulated-to-be-profitable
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
```

## M1 scope

`FlashArbExecutor` implements the Aave V3 receiver callback:

1. owner requests a flash loan,
2. pool sends funds and calls `executeOperation`,
3. strategy runs (empty in M1 — premium is pre-funded in tests),
4. executor approves `amount + premium`,
5. pool pulls repayment; any failure reverts the whole transaction.

Tests prove the success path, the atomic revert path, access control and callback origin.

## Safety rules

- Never commit `.env` or private keys.
- Never deploy to mainnet without explicit user approval.
- Simulate every transaction before sending.
- Executor holds no funds at rest; dedicated gas wallet only.
- Roadmap and budget: see `docs/PLAN.md`.

## Disclaimer

Experimental software. Flash-loan arbitrage is extremely competitive; expect to
spend the gas budget while learning. Nothing here is financial advice.
