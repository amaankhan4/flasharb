#!/usr/bin/env node
// M2.5 market screen: token metadata, Aave reserve status, USDC pools, depth,
// and a $10 probe quote across the four enabled venues. Read-only.
//
// Run: npm run screen:markets
//
// Results from the 2026-12-12 screen are recorded in docs/ADDRESSES.md. This
// script is intentionally separate from the scanner: it is a one-off diligence
// tool, not part of the live loop.
import { createPublicClient, formatUnits, http, parseAbi } from "viem";

const rpcUrl = process.env.ARBITRUM_RPC_URL;
if (!rpcUrl) {
  console.error("Missing ARBITRUM_RPC_URL. Copy .env.example to .env and set it.");
  process.exit(1);
}

const client = createPublicClient({ transport: http(rpcUrl) });

const USDC = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831";
const AAVE_POOL = "0x794a61358D6845594F94dc1DB02A252b5b4814aD";
const V3_FACTORY = "0x1F98431c8aD98523631AE4a59f267346ea31F984";
const QUOTER = "0xb27308f9F90D607463bb33eA1BeBb41C27CE5AB6";
const ZERO = "0x0000000000000000000000000000000000000000";

const V2S = [
  ["Uniswap V2", "0xf1D7CC64Fb4452F05c498126312eBE29f30Fbcf9", "0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24"],
  ["Sushi", "0xc35DADB65012eC5796536bD9864eD8773aBc74C4", "0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506"],
  ["Camelot", "0x6EcCab422D763aC031210895C81787E87B43A652", "0xc873fEcbd354f5A56E00E710B90EF4201db2448d"],
];

// Sources: docs/ADDRESSES.md. Tier B first; ARB/WBTC/LINK included as fallbacks
// after the Tier B pools proved thin. UNI is omitted (not Arbitrum-native).
const TOKENS = [
  ["GMX", "0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a"],
  ["PENDLE", "0x0c880f6761F1af8d9Aa9C466984b80DAb9a8c9e8"],
  ["GRAIL", "0x3d9907F9a368ad0a51Be60f7Da3b97cf940982D8"],
  ["MAGIC", "0x539bdE0d7Dbd336b79148AA742883198BBF60342"],
  ["RDNT", "0x3082CC23568eA640225c2467653dB90e9250AaA0"],
  ["ARB", "0x912CE59144191C1204E64559FE8253a0e49E6548"],
  ["WBTC", "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f"],
  ["LINK", "0xf97f4df75117a78c1A5a0DBb814Af92458539FB4"],
];

const erc20Abi = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
]);
const v3FactoryAbi = parseAbi([
  "function getPool(address,address,uint24) view returns (address)",
]);
const v3PoolAbi = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)",
  "function liquidity() view returns (uint128)",
]);
const v2FactoryAbi = parseAbi([
  "function getPair(address,address) view returns (address)",
]);
const v2PairAbi = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function getReserves() view returns (uint112,uint112,uint32)",
]);
const routerAbi = parseAbi([
  "function getAmountsOut(uint256,address[]) view returns (uint256[])",
]);
const quoterAbi = parseAbi([
  "function quoteExactInputSingle(address,address,uint24,uint256,uint160) returns (uint256)",
]);
const aavePoolAbi = parseAbi([
  "function getReserveData(address) view returns ((uint256 configuration,uint128 liquidityIndex,uint128 currentLiquidityRate,uint128 variableBorrowIndex,uint128 currentVariableBorrowRate,uint128 currentStableBorrowRate,uint40 lastUpdateTimestamp,uint16 id,address aTokenAddress,address stableDebtTokenAddress,address variableDebtTokenAddress,address interestRateStrategyAddress,uint128 accruedToTreasury,uint128 unbacked,uint128 isolationModeTotalDebt))",
]);

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const num = (value, decimals) => Number(formatUnits(value, decimals));
const fmt = (value, digits = 2) =>
  value.toLocaleString("en-US", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });

function priceFromSqrt(sqrtPriceX96, baseIsToken0, baseDecimals, quoteDecimals) {
  const q192 = 2n ** 192n;
  const priceX192 = sqrtPriceX96 * sqrtPriceX96;
  const scale = 10n ** 18n;
  const numerator = baseIsToken0
    ? priceX192 * 10n ** BigInt(baseDecimals) * scale
    : q192 * 10n ** BigInt(baseDecimals) * scale;
  const denominator = baseIsToken0
    ? q192 * 10n ** BigInt(quoteDecimals)
    : priceX192 * 10n ** BigInt(quoteDecimals);
  return Number(numerator / denominator) / 1e18;
}

async function aaveStatus(address) {
  try {
    const data = await client.readContract({
      address: AAVE_POOL,
      abi: aavePoolAbi,
      functionName: "getReserveData",
      args: [address],
    });
    const configuration = data.configuration;
    const active = (configuration >> 56n) & 1n;
    const frozen = (configuration >> 57n) & 1n;
    const paused = (configuration >> 60n) & 1n;
    return `active=${active} frozen=${frozen} paused=${paused} id=${data.id}`;
  } catch {
    return "not listed / no reserve";
  }
}

async function screenToken(label, address) {
  let symbol;
  let decimals;
  try {
    [symbol, decimals] = await Promise.all([
      client.readContract({ address, abi: erc20Abi, functionName: "symbol" }),
      client.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
    ]);
  } catch (error) {
    console.log(`${label}: METADATA FAILED (${error.shortMessage ?? error.message})\n`);
    return;
  }

  console.log(`${label} (${symbol}, ${decimals} decimals) ${address}`);
  console.log(`  Aave: ${await aaveStatus(address)}`);

  const rows = [];

  const addV3 = async (feeTier) => {
    const pool = await client.readContract({
      address: V3_FACTORY,
      abi: v3FactoryAbi,
      functionName: "getPool",
      args: [address, USDC, feeTier],
    });
    if (pool === ZERO) return;

    const [token0, token1, slot0, liquidity] = await Promise.all([
      client.readContract({ address: pool, abi: v3PoolAbi, functionName: "token0" }),
      client.readContract({ address: pool, abi: v3PoolAbi, functionName: "token1" }),
      client.readContract({ address: pool, abi: v3PoolAbi, functionName: "slot0" }),
      client.readContract({ address: pool, abi: v3PoolAbi, functionName: "liquidity" }),
    ]);
    const [balance0, balance1] = await Promise.all([
      client.readContract({ address: token0, abi: erc20Abi, functionName: "balanceOf", args: [pool] }),
      client.readContract({ address: token1, abi: erc20Abi, functionName: "balanceOf", args: [pool] }),
    ]);

    const baseIsToken0 = same(token0, address);
    const baseBalance = baseIsToken0 ? balance0 : balance1;
    const quoteBalance = baseIsToken0 ? balance1 : balance0;
    const active = liquidity > 0n;
    const price = active ? priceFromSqrt(slot0[0], baseIsToken0, decimals, 6) : 0;
    const tvlUsd = active
      ? num(quoteBalance, 6) + num(baseBalance, decimals) * price
      : 0;

    let quote10 = 0n;
    try {
      quote10 = await client.readContract({
        address: QUOTER,
        abi: quoterAbi,
        functionName: "quoteExactInputSingle",
        args: [USDC, address, feeTier, 10_000_000n, 0n],
      });
    } catch {}

    rows.push({
      venue: `UniV3 ${feeTier / 10_000}%`,
      pool,
      tvlUsd,
      price,
      quote10,
      note: active ? `L=${liquidity}` : "L=0 (inactive)",
    });
  };

  const addV2 = async (name, factory, routerAddress) => {
    const pair = await client.readContract({
      address: factory,
      abi: v2FactoryAbi,
      functionName: "getPair",
      args: [address, USDC],
    });
    if (pair === ZERO) return;

    const [token0, token1, reserves] = await Promise.all([
      client.readContract({ address: pair, abi: v2PairAbi, functionName: "token0" }),
      client.readContract({ address: pair, abi: v2PairAbi, functionName: "token1" }),
      client.readContract({ address: pair, abi: v2PairAbi, functionName: "getReserves" }),
    ]);
    const baseIsToken0 = same(token0, address);
    const baseReserve = baseIsToken0 ? reserves[0] : reserves[1];
    const quoteReserve = baseIsToken0 ? reserves[1] : reserves[0];
    const price = num(quoteReserve, 6) / num(baseReserve, decimals);
    const tvlUsd = 2 * num(quoteReserve, 6);

    let quote10 = 0n;
    try {
      const amounts = await client.readContract({
        address: routerAddress,
        abi: routerAbi,
        functionName: "getAmountsOut",
        args: [10_000_000n, [USDC, address]],
      });
      quote10 = amounts[1];
    } catch {}

    rows.push({ venue: name, pool: pair, tvlUsd, price, quote10, note: "" });
  };

  await Promise.all([
    ...[100, 500, 3000, 10000].map((fee) => addV3(fee)),
    ...V2S.map(([name, factory, router]) => addV2(name, factory, router)),
  ]);

  rows.sort((a, b) => b.tvlUsd - a.tvlUsd);
  if (rows.length === 0) {
    console.log("  NO USDC POOLS\n");
    return;
  }

  for (const row of rows) {
    console.log(
      `  ${row.venue.padEnd(14)} ${row.pool}  TVL $${fmt(row.tvlUsd, 0).padStart(12)}  ` +
        `price $${fmt(row.price, 4)}  10 USDC -> ${num(row.quote10, decimals).toFixed(6)} ${symbol}  ${row.note}`,
    );
  }
  console.log("");
}

async function main() {
  const blockNumber = await client.getBlockNumber();
  console.log(`M2.5 market screen — Arbitrum One block ${blockNumber}\n`);
  for (const [label, address] of TOKENS) {
    try {
      await screenToken(label, address);
    } catch (error) {
      console.log(`${label}: SCREEN FAILED (${error.shortMessage ?? error.message})\n`);
    }
  }
}

main().catch((error) => {
  console.error(error.shortMessage ?? error.message);
  process.exit(1);
});
