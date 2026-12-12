# Verified contract addresses — Arbitrum One

**Last verified:** 2026-12-12 by `scripts/verify-addresses.mjs`
(RPC: Arbitrum One, chain ID 42161). Re-run `npm run verify:addresses` after any
address change.

> **What is an address?** Every account and every smart contract on a blockchain
> lives at an address (the `0x…` value). To use Aave or a DEX, our code must call
> the exact address of that contract. "Verifying" means confirming the address
> from official docs **and** checking on-chain that real code exists and the
> contract answers as expected. "Recording" means writing it here — this file is
> the single source of truth that `bot/src/config.ts` will import.

## Core protocol

| Contract | Address | Source | On-chain check |
|---|---|---|---|
| Aave V3 Pool | `0x794a61358D6845594F94dc1DB02A252b5b4814aD` | [bgd-labs/aave-address-book](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Arbitrum.sol) | code + `FLASHLOAN_PREMIUM_TOTAL()` = **5 bps (0.05%)** + `ADDRESSES_PROVIDER()` matches |
| Aave PoolAddressesProvider | `0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb` | same | returned by Pool |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | [mds1/multicall](https://github.com/mds1/multicall) | code present |

## Tokens

| Token | Address | Decimals | Symbol on-chain |
|---|---|---|---|
| USDC (native) | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` | 6 | `USDC` |
| USDC.e (bridged) | `0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8` | 6 | `USDC` (note: not `USDC.e`) |
| WETH | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` | 18 | `WETH` |
| ARB | `0x912CE59144191C1204E64559FE8253a0e49E6548` | 18 | `ARB` |

Sources: Aave address book (`AaveV3ArbitrumAssets`) + on-chain metadata checks.

## DEXes

| Contract | Address | Source | On-chain check |
|---|---|---|---|
| Uniswap V3 Factory | `0x1F98431c8aD98523631AE4a59f267346ea31F984` | [Uniswap sdk-core](https://github.com/Uniswap/sdk-core/blob/main/src/addresses.ts) | `feeAmountTickSpacing`: 500→10, 3000→60, 10000→200 |
| Uniswap V3 SwapRouter | `0xE592427A0AEce92De3Edee1F18E0157C05861564` | same | `factory()` + `WETH9()` match |
| Uniswap SwapRouter02 | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | same | `factory()` + `WETH9()` match |
| Uniswap Quoter (V1) | `0xb27308f9F90D607463bb33eA1BeBb41C27CE5AB6` | same | `factory()` + `WETH9()` match |
| Camelot V2 Router | `0xc873fEcbd354f5A56E00E710B90EF4201db2448d` | [Camelot docs](https://docs.camelot.exchange/contracts/arbitrum/one-mainnet) | `factory()` = `0x6EcCab422D763aC031210895C81787E87B43A652`, `WETH()` matches |
| Camelot V2 Factory (derived) | `0x6EcCab422D763aC031210895C81787E87B43A652` | read from router | has code |
| Camelot V3 SwapRouter | `0x1F721E2E82F6676FCE4eA07A5958cF098D339e18` | Camelot docs | code present (ABI not wired yet) |

## Still to verify (M2)

| Contract | Status |
|---|---|
| SushiSwap V2/V3 addresses on Arbitrum | docs are JS-rendered; verify via SDK/on-chain before enabling |
| Camelot V3 Quoter / Factory | needed only if we route through Camelot V3 |
| Uniswap V3 QuoterV2 (`0x61fF…B21e`) | optional — Quoter V1 is verified; QuoterV2 can replace it later |

## Rules

1. Copy addresses from official docs, then run `npm run verify:addresses`.
2. Record the exact source URL and date.
3. `bot/src/config.ts` must import from this verified set — never hardcode
   addresses inline in strategy code.
