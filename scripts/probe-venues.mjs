#!/usr/bin/env node
// Venue probe: verify candidate V3 factory/quoter deployments on Arbitrum and
// screen their USDC pools (TVL + probe quotes) for the enabled markets.
// Read-only diligence tool. Run: npm run probe:venues
//
// Sources (re-verify before trusting):
// - SushiSwap V3 (clAMM): https://docs.sushi.com/contracts/clamm (42161 rows)
// - PancakeSwap V3: https://developer.pancake.xyz/contracts/v3/addresses
import { createPublicClient, formatUnits, http, parseAbi } from "viem";

const rpcUrl = process.env.ARBITRUM_RPC_URL;
if (!rpcUrl) {
  console.error("Missing ARBITRUM_RPC_URL. Copy .env.example to .env and set it.");
  process.exit(1);
}
const client = createPublicClient({ transport: http(rpcUrl) });

const USDC = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831";
const TOKENS = [
  ["WETH", "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", 18],
  ["GMX", "0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a", 18],
  ["ARB", "0x912CE59144191C1204E64559FE8253a0e49E6548", 18],
  ["WBTC", "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f", 8],
];

const VENUES = [
  {
    name: "SushiSwap V3",
    factory: "0x1af415a1eba07a4986a52b6f2e7de7003d82231e",
    quoter: "0x0524e833ccd057e4d7a296e3aaab9f7675964ce1",
    router: null,
  },
  {
    name: "PancakeSwap V3",
    factory: "0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865",
    quoter: "0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997",
    router: "0x1b81D678ffb9C0263b24A97847620C99d213eB14",
  },
];

const FEE_TIERS = [100, 500, 2500, 3000, 10000];

const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);
const factoryAbi = parseAbi([
  "function getPool(address,address,uint24) view returns (address)",
  "function feeAmountTickSpacing(int24) view returns (int24)",
  "function owner() view returns (address)",
]);
const poolAbi = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function fee() view returns (uint24)",
  "function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)",
  "function liquidity() view returns (uint128)",
]);
const quoterAbi = parseAbi([
  // Sushi/Pancake quoters are QuoterV2-style: struct params, tuple returns.
  "function quoteExactInputSingle((address,address,uint256,uint24,uint160)) returns (uint256,uint160,uint32,uint256)",
  "function factory() view returns (address)",
]);
const routerAbi = parseAbi([
  "function factory() view returns (address)",
  "function WETH9() view returns (address)",
]);

const ZERO = "0x0000000000000000000000000000000000000000";
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const num = (v, d) => Number(formatUnits(v, d));
const fmt = (v, digs = 2) =>
  v.toLocaleString("en-US", { maximumFractionDigits: digs, minimumFractionDigits: digs });

function spotPrice(sqrtX96, baseIsToken0, baseDec, quoteDec) {
  const q192 = 2n ** 192n;
  const p = sqrtX96 * sqrtX96;
  const scale = 10n ** 18n;
  const n = baseIsToken0
    ? p * 10n ** BigInt(baseDec) * scale
    : q192 * 10n ** BigInt(baseDec) * scale;
  const d = baseIsToken0
    ? q192 * 10n ** BigInt(quoteDec)
    : p * 10n ** BigInt(quoteDec);
  return Number(n / d) / 1e18;
}

async function tryRead(address, abi, fn, args = []) {
  try {
    return await client.readContract({ address, abi, functionName: fn, args });
  } catch {
    return null;
  }
}

async function quote(quoter, tokenIn, tokenOut, fee, amountIn) {
  try {
    const result = await client.readContract({
      address: quoter,
      abi: quoterAbi,
      functionName: "quoteExactInputSingle",
      args: [[tokenIn, tokenOut, amountIn, fee, 0n]],
    });
    return result[0];
  } catch {
    return 0n;
  }
}

async function probeVenue(venue) {
  console.log(`\n=== ${venue.name} ===`);
  const code = await client.getBytecode({ address: venue.factory });
  console.log(`factory ${venue.factory} code=${code ? `${(code.length - 2) / 2}B` : "NONE"}`);
  const qcode = await client.getBytecode({ address: venue.quoter });
  console.log(`quoter  ${venue.quoter} code=${qcode ? `${(qcode.length - 2) / 2}B` : "NONE"}`);
  const qFactory = await tryRead(venue.quoter, quoterAbi, "factory");
  console.log(`quoter.factory() = ${qFactory ?? "(failed)"}`);
  if (venue.router) {
    const rFactory = await tryRead(venue.router, routerAbi, "factory");
    const weth9 = await tryRead(venue.router, routerAbi, "WETH9");
    console.log(`router ${venue.router} factory()=${rFactory} WETH9()=${weth9}`);
  }
  for (const fee of FEE_TIERS) {
    const spacing = await tryRead(venue.factory, factoryAbi, "feeAmountTickSpacing", [fee]);
    console.log(`  fee ${fee}: tickSpacing=${spacing ?? "(none)"}`);
  }

  for (const [symbol, token, decimals] of TOKENS) {
    console.log(`\n-- ${symbol}/USDC --`);
    const rows = [];
    for (const fee of FEE_TIERS) {
      const pool = await tryRead(venue.factory, factoryAbi, "getPool", [token, USDC, fee]);
      if (!pool || pool === ZERO) continue;
      const [token0, token1, slot0, liquidity] = await Promise.all([
        client.readContract({ address: pool, abi: poolAbi, functionName: "token0" }),
        client.readContract({ address: pool, abi: poolAbi, functionName: "token1" }),
        client.readContract({ address: pool, abi: poolAbi, functionName: "slot0" }),
        client.readContract({ address: pool, abi: poolAbi, functionName: "liquidity" }),
      ]);
      const [bal0, bal1] = await Promise.all([
        client.readContract({ address: token0, abi: erc20Abi, functionName: "balanceOf", args: [pool] }),
        client.readContract({ address: token1, abi: erc20Abi, functionName: "balanceOf", args: [pool] }),
      ]);
      const baseIs0 = same(token0, token);
      const baseBal = baseIs0 ? bal0 : bal1;
      const quoteBal = baseIs0 ? bal1 : bal0;
      const active = liquidity > 0n;
      const price = active ? spotPrice(slot0[0], baseIs0, decimals, 6) : 0;
      const tvl = active ? num(quoteBal, 6) + num(baseBal, decimals) * price : 0;

      const probes = {};
      for (const usdAmt of [100, 1000, 5000]) {
        const amt = BigInt(usdAmt) * 10n ** 6n;
        const out = await quote(venue.quoter, USDC, token, fee, amt);
        probes[usdAmt] = out;
      }
      rows.push({ fee, pool, tvl, price, liquidity, probes, active });
    }
    rows.sort((a, b) => b.tvl - a.tvl);
    if (!rows.length) console.log("  (no pools)");
    for (const r of rows) {
      const q = [100, 1000, 5000]
        .map((a) => `$${a}->${num(r.probes[a], decimals).toFixed(6)}`)
        .join("  ");
      console.log(
        `  fee ${String(r.fee).padStart(5)} ${r.pool} TVL $${fmt(r.tvl, 0).padStart(11)} ` +
          `price $${fmt(r.price, 4)} ${r.active ? "" : "[L=0] "}${q}`,
      );
    }
  }
}

const block = await client.getBlockNumber();
console.log(`Venue probe — Arbitrum One block ${block}`);
for (const venue of VENUES) {
  try {
    await probeVenue(venue);
  } catch (e) {
    console.log(`${venue.name}: PROBE FAILED (${e.shortMessage ?? e.message})`);
  }
}
