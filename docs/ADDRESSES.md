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
| Aave V3 ETH Oracle | `0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7` | [bgd-labs/aave-address-book](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Arbitrum.sol) | `getAssetPrice(WETH)` returns an 8-decimal ETH/USD price |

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
| Uniswap V2 Factory | `0xf1D7CC64Fb4452F05c498126312eBE29f30Fbcf9` | [Uniswap docs](https://docs.uniswap.org/contracts/v2/reference/smart-contracts/factory) | `getPair(USDC, WETH)` returns the live pair |
| Uniswap V2 Router | `0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24` | Uniswap docs | `factory()` + `WETH()` match |
| SushiSwap V2 Factory | `0xc35DADB65012eC5796536bD9864eD8773aBc74C4` | [Sushi docs/SDK](https://docs.sushi.com/) | `getPair(USDC, WETH)` returns the live pair |
| SushiSwap V2 Router | `0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506` | Sushi docs/SDK | `factory()` + `WETH()` match |
| Camelot V2 Router | `0xc873fEcbd354f5A56E00E710B90EF4201db2448d` | [Camelot docs](https://docs.camelot.exchange/contracts/arbitrum/one-mainnet) | `factory()` = `0x6EcCab422D763aC031210895C81787E87B43A652`, `WETH()` matches |
| Camelot V2 Factory (derived) | `0x6EcCab422D763aC031210895C81787E87B43A652` | read from router | has code |
| Camelot V3 SwapRouter | `0x1F721E2E82F6676FCE4eA07A5958cF098D339e18` | Camelot docs | code present (ABI not wired yet) |

## WETH/USDC pools discovered (2026-12-12)

TVL is approximate, measured at block ~532,600,000; it changes constantly.
Camelot's native-USDC pool is very small and only included because the TVL floor
is $100 for experiments.

| Venue | Fee | Pool | TVL |
|---|---|---|---|
| Uniswap V3 | 0.01% | `0x6f38e884725a116C9C7fBF208e79FE8828a2595F` | ~$80.8k |
| Uniswap V3 | 0.05% | `0xC6962004f452bE9203591991D15f6b388e09E8D0` | ~$18.26M |
| Uniswap V3 | 0.3% | `0xc473e2aEE3441BF9240Be85eb122aBB059A3B57c` | ~$2.55M |
| Uniswap V3 | 1% | `0x42FC852A750BA93D5bf772ecdc857e87a86403a9` | ~$63.4k |
| Uniswap V2 | 0.30% | `0xF64Dfe17C8b87F012FCf50FbDA1D62bfA148366a` | ~$40.4k |
| SushiSwap V2 | 0.30% | `0x57b85FEf094e10b5eeCDF350Af688299E9553378` | ~$9.2k |
| Camelot V2 | 0.30% | `0x54B26fAf3671677C19F70c4B879A6f7B898F732c` | ~$257 |

## Still to verify (M2.5)

| Contract | Status |
|---|---|
| Tier B token addresses (GMX, PENDLE, GRAIL, MAGIC, RDNT) | must come from official docs + on-chain metadata check |
| Tier B pools across Uniswap V3/V2, Sushi, Camelot | discover + TVL + quote check before enabling |
| Aave reserve status for Tier B tokens | optional for USDC-loan cycles; check before using as loan asset |
| Camelot V3 Quoter / Factory | needed only if we route through Camelot V3 |
| SushiSwap V3 | not needed yet; evaluate in M5 |
| Uniswap V3 QuoterV2 (`0x61fF…B21e`) | optional — Quoter V1 is verified; QuoterV2 can replace it later |

## Rules

1. Copy addresses from official docs, then run `npm run verify:addresses`.
2. Record the exact source URL and date.
3. `bot/src/config.ts` must import from this verified set — never hardcode
   addresses inline in strategy code.
