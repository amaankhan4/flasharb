# Verified contract addresses

> Never hardcode an address from memory. Every entry needs an official source
> URL and a verification date. Update this file before wiring addresses into code.

## Arbitrum One (chain id 42161)

| Contract | Address | Source | Verified |
|---|---|---|---|
| Aave V3 Pool | _TBD_ | https://aave.com/docs/resources/addresses | — |
| Uniswap V3 SwapRouter | _TBD_ | https://docs.uniswap.org/contracts/v3/reference/deployments | — |
| Uniswap V3 QuoterV2 | _TBD_ | same | — |
| Uniswap V3 Factory | _TBD_ | same | — |
| USDC (native) | _TBD_ | https://docs.arbitrum.io | — |
| WETH | _TBD_ | https://docs.arbitrum.io | — |
| ARB | _TBD_ | https://docs.arbitrum.io | — |
| Second DEX router | _TBD_ | decide in M2 | — |

## Arbitrum Sepolia (testnet)

| Contract | Address | Source | Verified |
|---|---|---|---|
| Aave V3 Pool (if deployed) | _TBD_ | Aave docs / governance forum | — |
| Uniswap V3 SwapRouter (if deployed) | _TBD_ | Uniswap docs | — |
| Test USDC | _TBD_ | faucet / docs | — |

## Rules

1. Copy addresses from official documentation, then verify on Arbiscan
   (contract name, verified source, expected functions).
2. Record the exact source URL and the date.
3. Update `bot/src/config.ts` only after this file is filled in.
