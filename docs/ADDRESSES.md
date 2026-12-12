# Verified contract addresses — Arbitrum One

**Last verified:** 2026-12-12 by `scripts/verify-addresses.mjs` and
`scripts/screen-markets.mjs` (RPC: Arbitrum One, chain ID 42161, block
~532,610,941). Re-run `npm run verify:addresses` and `npm run screen:markets`
after any address or market change.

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
| GMX | `0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a` | 18 | `GMX` |
| PENDLE | `0x0c880f6761F1af8d9Aa9C466984b80DAb9a8c9e8` | 18 | `PENDLE` |
| GRAIL | `0x3d9907F9a368ad0a51Be60f7Da3b97cf940982D8` | 18 | `GRAIL` |
| MAGIC | `0x539bdE0d7Dbd336b79148AA742883198BBF60342` | 18 | `MAGIC` |
| RDNT | `0x3082CC23568eA640225c2467653dB90e9250AaA0` | 18 | `RDNT` |
| ARB | `0x912CE59144191C1204E64559FE8253a0e49E6548` | 18 | `ARB` |
| WBTC | `0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f` | 8 | `WBTC` |
| LINK | `0xf97f4df75117a78c1A5a0DBb814Af92458539FB4` | 18 | `LINK` |

Sources: Aave address book (`AaveV3ArbitrumAssets`) + on-chain metadata checks;
Tier B natives from the official project docs and cross-checked on-chain;
ARB/WBTC/LINK cross-checked with CoinGecko and the Aave address book.

Aave V3 reserve status (checked via `getReserveData`): **ARB listed (id 14),
WBTC listed (id 3), LINK listed**. GMX/PENDLE/GRAIL/MAGIC/RDNT are **not** Aave
reserves. This does not affect the current cycles: the loan asset is always
native USDC.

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
| SushiSwap V3 Factory (clAMM) | `0x1af415a1eba07a4986a52b6f2e7de7003d82231e` | [Sushi docs](https://docs.sushi.com/contracts/clamm) (42161 row) | code 24535B; `getPool` returns live pools |
| SushiSwap V3 Quoter | `0x0524e833ccd057e4d7a296e3aaab9f7675964ce1` | same | `factory()` returns the Sushi V3 factory; QuoterV2-struct quotes work |
| PancakeSwap V3 Factory | `0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865` | [Pancake developer docs](https://developer.pancake.xyz/contracts/v3/addresses) | code 5151B; `getPool` returns live pools |
| PancakeSwap V3 SwapRouter | `0x1b81D678ffb9C0263b24A97847620C99d213eB14` | same | `factory()` + `WETH9()` match |
| PancakeSwap V3 QuoterV2 | `0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997` | same | `factory()` matches; struct-param quotes work |

Notes on the two new V3 venues:

- Both use **QuoterV2-style struct params** `(tokenIn, tokenOut, amountIn, fee,
  sqrtPriceLimitX96)` — config flag `quoterKind: "v2"` (Uniswap stays `"v1"`).
- Neither factory answers `feeAmountTickSpacing` the Uniswap way; discovery uses
  `factory.getPool` + `pool.fee()` only, which works for both.
- SushiSwap's clAMM table lists no standalone SwapRouter (routing goes through
  their aggregator), so fork route simulation cannot execute a sushi-v3 leg yet.
  Scanner quoting works without it. Pancake's router is wired in `ROUTERS`.

## WETH/USDC pools discovered (2026-12-12)

TVL is approximate, measured at block ~532,610,941; it changes constantly. The
$10,000 floor now excludes SushiSwap V2 (~$9.2k) and Camelot V2 (~$515).

| Venue | Fee | Pool | TVL |
|---|---|---|---|
| Uniswap V3 | 0.01% | `0x6f38e884725a116C9C7fBF208e79FE8828a2595F` | ~$80.6k |
| Uniswap V3 | 0.05% | `0xC6962004f452bE9203591991D15f6b388e09E8D0` | ~$18.22M |
| Uniswap V3 | 0.3% | `0xc473e2aEE3441BF9240Be85eb122aBB059A3B57c` | ~$2.55M |
| Uniswap V3 | 1% | `0x42FC852A750BA93D5bf772ecdc857e87a86403a9` | ~$62.9k |
| Uniswap V2 | 0.30% | `0xF64Dfe17C8b87F012FCf50FbDA1D62bfA148366a` | ~$40.4k |
| SushiSwap V2 | 0.30% | `0x57b85FEf094e10b5eeCDF350Af688299E9553378` | ~$9.2k — below floor |
| Camelot V2 | 0.30% | `0x54B26fAf3671677C19F70c4B879A6f7B898F732c` | ~$515 — below floor |

## M2.5 Tier B / fallback screen (2026-12-12)

Screen: `npm run screen:markets` at block ~532,610,941. For each token it checks
symbol, decimals, Aave reserve status, all USDC pools across Uniswap V3/V2,
SushiSwap V2 and Camelot V2, TVL, and a $10 probe quote.

| Token | Best usable pools (TVL) | Verdict |
|---|---|---|
| GMX | UniV3 1% ~$237.9k; 0.3% ~$154.4k | **enabled** — two executable pools |
| PENDLE | UniV3 0.3% ~$140.3k; 1% sell quote returns 0; 0.05% TVL is not executable | dropped — only one venue |
| GRAIL | max ~$24 | dropped — dead |
| MAGIC | ≤$5 | dropped — dead |
| RDNT | ≤$16 | dropped — dead |
| ARB | 0.3% ~$148.9k; 0.05% ~$52.4k; V2 ~$10.7k; 1% ~$6.45k | **enabled** — three pools above floor |
| WBTC | 0.05% ~$3.55M; 0.3% ~$249.4k; 1% ~$3.58k; V2 ~$402 | **enabled** — two pools above floor |
| LINK | only one pool above $10k | not enabled |

Notes:

- PENDLE's 0.05% pool has zero active liquidity / an extreme sqrt price, so its
  headline TVL cannot be traded. The 1% pool returns 0 on the sell quote.
- GRAIL/MAGIC/RDNT are effectively dead at the $10k floor. Do not re-enable
  without a fresh screen.
- GMX is not an Aave reserve; ARB and WBTC are. The loan asset is USDC, so this
  does not affect the two-leg cycles.

## Additional V3 venues (screened 2026-12-12)

Screen: `npm run probe:venues` at block ~532,625,371. Depth added by the two new
venues (USDC pools above the $10k floor):

| Venue | Market | Pool | TVL |
|---|---|---|---|
| PancakeSwap V3 | WETH/USDC | 0.05% `0xd9e2a1a61B6E61b275cEc326465d417e52C1b95c` | ~$528.0k |
| PancakeSwap V3 | WETH/USDC | 0.01% `0x7fCDC35463E3770c2fB992716Cd070B63540b947` | ~$150.9k |
| SushiSwap V3 | WETH/USDC | 0.05% `0xf3Eb87C1F6020982173C908E7eB31aA66c1f0296` | ~$235.9k |
| PancakeSwap V3 | WBTC/USDC | 0.05% `0x843aC8dc6D34AEB07a56812b8b36429eE46BDd07` | ~$99.9k |
| PancakeSwap V3 | ARB/USDC | 0.05% `0x9fFCA51D23Ac7F7df82da414865Ef1055E5aFCc3` | ~$44.4k |

Everything else on the two venues is below the floor or zero-liquidity (GMX has
no Pancake pool; its Sushi 1% pool is `L=0`). Beware zero-liquidity pools with
extreme sqrt prices: the scanner now refuses to mark `liquidity == 0` pools
ready, after one such pool (Pancake WBTC 0.25%) produced a garbage spot/TVL and a
fake candidate in testing.

## Final enabled markets

| Market | Pools above the $10k floor | Notes |
|---|---|---|
| WETH/USDC | UniV3 0.01%, 0.05%, 0.3%, 1%; UniV2; SushiV3 0.05%; PancakeV3 0.01%, 0.05% | Sushi V2 ~$9.2k and Camelot ~$515 excluded |
| GMX/USDC | UniV3 1%, 0.3% | only two executable pools |
| ARB/USDC | UniV3 0.3%, 0.05%; UniV2; PancakeV3 0.05% | 1% at ~$6.45k excluded |
| WBTC/USDC | UniV3 0.05%, 0.3%; PancakeV3 0.05% | 1%, V2, SushiV3 below floor |

Loan/quote asset: native USDC for all four. 51 pools are discovered across 22
(market, venue) adapters; 16 pass the floor.

## Still to verify (M3+)

| Contract | Status |
|---|---|
| Ramses pools | not screened yet (different, tickSpacing-based factory interface) |
| SushiSwap V3 SwapRouter | none listed in Sushi's clAMM table; needed for fork-sim of sushi-v3 legs |
| Camelot V3 Quoter / Factory | optional; not needed for current two-leg cycles |
| Uniswap V3 QuoterV2 (`0x61fF…B21e`) | optional — Quoter V1 is verified and working |
| Aave Arbitrum Sepolia deployment | verify before the M4 testnet rehearsal |

## Rules

1. Copy addresses from official docs, then run `npm run verify:addresses`.
2. Record the exact source URL and date.
3. `bot/src/config.ts` must import from this verified set — never hardcode
   addresses inline in strategy code.
