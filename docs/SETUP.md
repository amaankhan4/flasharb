# Setup — Arbitrum RPC, environment, wallet

Everything here is **read-only** until M4. No private key is needed for M2.

## 1. Get a free Arbitrum RPC URL (Alchemy recommended)

1. Go to <https://www.alchemy.com> and create a free account.
2. Open the dashboard → **Create new app**:
   - Name: `flasharb`
   - Chain: **Arbitrum**
   - Network: **Arbitrum Mainnet**
3. Open the app and copy its **HTTPS URL**
   (looks like `https://arb-mainnet.g.alchemy.com/v2/...`).
4. Create a second app with Network **Arbitrum Sepolia** and copy its URL too.

Alternatives: QuickNode, Infura, or the public endpoint
`https://arb1.arbitrum.io/rpc` (rate-limited — fine for a one-off check, not for
a scanner). Free tiers are enough for M2.

## 2. Configure the project

```powershell
Copy-Item .env.example .env
```

Edit `.env`:

```dotenv
ARBITRUM_RPC_URL=https://arb-mainnet.g.alchemy.com/v2/YOUR_KEY
ARBITRUM_SEPOLIA_RPC_URL=https://arb-sepolia.g.alchemy.com/v2/YOUR_KEY
```

`.env` is gitignored. `hardhat.config.ts` loads it via `dotenv/config`, so the
same file works for Hardhat and (later) the bot.

### Alternative: Hardhat keystore (encrypted)

```powershell
npx hardhat keystore set ARBITRUM_RPC_URL
npx hardhat keystore set ARBITRUM_SEPOLIA_RPC_URL
```

Keystore values take precedence over environment variables. Useful if you don't
want plain-text URLs on disk; the bot will still use `.env` later.

## 3. Verify the connection

Expected chain IDs: Arbitrum One = `42161` (`0xa4b1`),
Arbitrum Sepolia = `421614` (`0x66eee`).

PowerShell (after setting the variable in `.env` and opening a new shell):

```powershell
$body = '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}'
Invoke-RestMethod -Method Post -Uri $env:ARBITRUM_RPC_URL `
  -ContentType "application/json" -Body $body
```

Or paste the URL directly:

```powershell
Invoke-RestMethod -Method Post -Uri "https://arb-mainnet.g.alchemy.com/v2/YOUR_KEY" `
  -ContentType "application/json" -Body '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}'
```

A healthy response contains `"result": "0xa4b1"`.

Or run the bundled health check (also works for Sepolia):

```powershell
npm run check:rpc
npm run check:rpc:sepolia
```

Example healthy output:

```
RPC:          Arbitrum One (chainId 42161)
Latest block: 532595432 (2026-12-12T06:41:02.000Z)
Gas price:    0.0201 gwei
Latency:      chainId 550 ms, blockNumber 399 ms
```

Latency includes the first TLS handshake; a warm connection is faster. 400 ms is
fine for M2 scanning, but too slow for competitive execution — revisit in M4/M5
(second provider or paid tier).

## 4. Wallet (M4 only — do not do this yet)

- Create a **fresh wallet** used only by the bot.
- Fund it with a small amount of ETH **on Arbitrum** for gas only.
- Put its private key in `.env` as `ARBITRUM_PRIVATE_KEY` — never anywhere else.
- Testnet first: use an Arbitrum Sepolia faucet to rehearse M4.
- Never reuse your main wallet, and never keep savings in the bot wallet.

## 6. Run the scanner (read-only, no key needed)

```powershell
npm run scan                                  # one live scan (4 markets)
npm run scan -- --watch                       # poll the latest block
npm run scan -- --block 532500000             # historical block
npm run scan -- --blocks 200 --step 10        # sample a block range
npm run scan -- --sizes 100,1000,5000 --top 4 # override size grid / pair count
npm run scan -- --json                        # machine-readable output
npm run screen:markets                        # token/pool/Aave diligence screen
```

Warm scan time is ~0.6 s per block; the first one-shot multi-market run takes
~4.4 s direct / ~5.4 s via npm including Node/viem startup and discovery of
15 (market, venue) adapters. `--watch` reuses the client and discovered pools.

The scanner is read-only: it never signs or sends a transaction.

## 7. Validate quotes and simulate a route

Local V2 math vs the real routers:

```powershell
node --env-file=.env scripts/validate-v2-quotes.mjs
```

Fork simulation of the best scanner route through the real Uniswap routers:

```powershell
$env:FORK_BLOCK='532614875'
npx hardhat run --network hardhatArbitrum --no-compile scripts/simulate-route.ts
```

`FORK_BLOCK` is optional; without it the fork uses the latest block. The script
impersonates Aave's aUSDC reserve on the fork and funds a throwaway Hardhat
account. It does **not** send anything to mainnet.

Full flash-loan fork test (M3: real Aave loan through the executor strategy):

```powershell
npm run test:fork
```

Deploy rehearsal on the fork (prints address + Arbiscan verify instructions):

```powershell
npx hardhat run --network hardhatArbitrum scripts/deploy-executor.ts
```

Live deploys (`--network arbitrumOne`) refuse to run without
`DEPLOY_CONFIRM=yes` — never deploy to mainnet without explicit approval.

## 8. Sanity checks

```powershell
npm install
npx hardhat build
npx hardhat test
npx tsc --noEmit
npm run test:bot
npm run verify:addresses   # re-check Aave/tokens/DEX addresses on-chain
npm run screen:markets     # re-check token/pool TVLs and probe quotes
npm run bench:rpc          # warm RPC latency (p50/p95)
```

`verify:addresses` should end with `All checks passed.` If an address ever fails,
stop and update `docs/ADDRESSES.md` before running the bot.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Configuration variable ... not found` | `.env` missing/typo, or shell started before editing `.env` |
| HTTP 429 | free-tier rate limit — slow down the scanner or use another provider |
| Wrong chain data | check `eth_chainId` (`0xa4b1` for Arbitrum One) |
| `dotenv` not loaded | ensure `import "dotenv/config"` is first in `hardhat.config.ts` |
