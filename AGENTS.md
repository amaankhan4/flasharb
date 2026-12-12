# FlashArb project — agent instructions

> **Read `docs/PLAN.md` and `docs/ARCHITECTURE.md` before doing anything.**
> `docs/PLAN.md` is the source of truth for status, decisions and next actions.

## Project

Flash-loan arbitrage bot on **Arbitrum**: Solidity executor (Aave V3) +
TypeScript bot (viem). Hardhat 3, ESM, Node 24, Windows/PowerShell.

## Hard rules

- Never commit `.env` or private keys; never use the user's main wallet.
- Never deploy to or transact on mainnet without explicit user approval.
- Simulate every transaction before sending; the executor must not hold funds at rest.
- Keep docs current: status → `docs/PLAN.md`; design → `docs/ARCHITECTURE.md`;
  addresses → `docs/ADDRESSES.md`.
- Run `npx hardhat build && npx hardhat test && npx tsc --noEmit && npm run test:bot`
  before claiming a task is done.

## Current milestone

**M3 — Strategy + guardrails.** M2.5 is complete: WETH/GMX/ARB/WBTC markets,
13/13 bot tests green. See `docs/PLAN.md` §4–5 for the checklist and next
actions. Do not start mainnet work until M3 is green.

## Project layout

```
contracts/        Solidity source files (*.sol) and unit tests (*.t.sol)
test/             TypeScript integration tests (node:test + viem)
docs/             PLAN.md, ARCHITECTURE.md, SETUP.md, ADDRESSES.md, LATENCY.md
bot/              off-chain bot (M2+)
hardhat.config.ts
```

## Working in this project

When writing or modifying tests, configuring `hardhat.config.ts`, or interacting with the network from TypeScript, invoke the **`hardhat`** skill. It covers Solidity and TypeScript testing, how to choose between them, `forge-std` cheatcodes, the `network.create()` API, `networkHelpers`, and the compile-then-typecheck workflow. The skill itself points to the matching `hardhat-toolbox-*` skill for toolbox-specific guidance (clients, contract interaction, assertions).

## Docs

- Hardhat 3 — https://hardhat.org/llms.txt
- viem — https://viem.sh/llms.txt
