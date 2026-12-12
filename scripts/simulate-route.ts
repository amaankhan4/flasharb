/**
 * Fork simulation of the DEX legs for the scanner's best pair.
 *
 * It forks Arbitrum at FORK_BLOCK (or latest), funds a Hardhat account with
 * USDC by impersonating Aave's aUSDC reserve, and executes the exact two swaps
 * through the real routers. The output is compared with the scanner quotes.
 *
 * This validates the quote engine and router calldata. It does NOT include the
 * Aave flash loan yet — the executor strategy lands in M3.
 *
 * Usage:
 *   $env:FORK_BLOCK='532602587'
 *   npx hardhat run --network hardhatArbitrum scripts/simulate-route.ts
 */
import { network } from "hardhat";
import { formatUnits, parseAbi, parseEther, parseUnits, type Address } from "viem";
import { erc20Abi } from "../bot/src/abis.ts";
import { COSTS, MARKETS, ROUTERS, TOKENS } from "../bot/src/config.ts";
import { computeCosts } from "../bot/src/costs.ts";
import { gasCostUsdc } from "../bot/src/math.ts";
import { scan } from "../bot/src/scanner.ts";
import type { PoolRef } from "../bot/src/types.ts";
import { createVenues } from "../bot/src/venues/registry.ts";

const AUSDC = "0x724dc807b04555b71ed48a6896b6F41593b8C637" as Address;
const FUNDING = parseUnits("1000", 6);

const v3RouterAbi = parseAbi([
  "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
]);

const v2RouterAbi = parseAbi([
  "function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)",
]);

function diffBps(expected: bigint, actual: bigint): number {
  if (expected === 0n) return 0;
  return Number(((actual - expected) * 10_000n) / expected);
}

function format(value: bigint, decimals: number, digits = 6): string {
  return Number(formatUnits(value, decimals)).toFixed(digits);
}

const connection = await network.create("hardhatArbitrum");
const { viem, networkHelpers } = connection;
const publicClient = await viem.getPublicClient();
const [wallet] = await viem.getWalletClients();
const blockNumber = await publicClient.getBlockNumber();
const block = await publicClient.getBlock({ blockNumber });

console.log(`Fork block: ${blockNumber}`);
const venues = await createVenues(publicClient, MARKETS, blockNumber);
const result = await scan(publicClient, venues, {
  blockNumber,
  // The fork reports a fixed 1 gwei; use the real Arbitrum base fee instead.
  gasPriceWei: block.baseFeePerGas ?? undefined,
});
const best = result.best;
if (!best) {
  throw new Error(`scanner found no pair: ${result.reason ?? "unknown reason"}`);
}
const market = MARKETS.find((candidate) => candidate.id === best.marketId);
if (!market) {
  throw new Error(`best pair references unknown market ${best.marketId}`);
}

console.log(
  `Scanner best: ${best.marketId} buy ${best.buyPool.label}, sell ${best.sellPool.label}, ` +
    `size $${best.sizeUsd}, quoted net $${format(best.netUsdc, 6, 4)}`,
);

// Fund the test wallet with USDC from Aave's aUSDC reserve.
await networkHelpers.impersonateAccount(AUSDC);
await networkHelpers.setBalance(AUSDC, parseEther("1"));
const whale = await viem.getWalletClient(AUSDC);
const transferHash = await whale.writeContract({
  address: TOKENS.USDC.address,
  abi: erc20Abi,
  functionName: "transfer",
  args: [wallet.account.address, FUNDING],
});
await publicClient.waitForTransactionReceipt({ hash: transferHash });

const usdcStart = await publicClient.readContract({
  address: TOKENS.USDC.address,
  abi: erc20Abi,
  functionName: "balanceOf",
  args: [wallet.account.address],
});
if (usdcStart < best.amountIn) {
  throw new Error(`funding failed: got ${usdcStart} USDC base units`);
}

const deadline = (await publicClient.getBlock()).timestamp + 3_600n;

async function swapV3(
  pool: PoolRef,
  tokenIn: Address,
  tokenOut: Address,
  amountIn: bigint,
  router: Address,
): Promise<void> {
  if (pool.feeTier === undefined) throw new Error(`missing fee tier for ${pool.label}`);
  await publicClient.waitForTransactionReceipt({
    hash: await wallet.writeContract({
      address: tokenIn,
      abi: erc20Abi,
      functionName: "approve",
      args: [router, amountIn],
    }),
  });
  await publicClient.waitForTransactionReceipt({
    hash: await wallet.writeContract({
      address: router,
      abi: v3RouterAbi,
      functionName: "exactInputSingle",
      args: [
        {
          tokenIn,
          tokenOut,
          fee: pool.feeTier,
          recipient: wallet.account.address,
          deadline,
          amountIn,
          amountOutMinimum: 0n,
          sqrtPriceLimitX96: 0n,
        },
      ],
    }),
  });
}

async function swapV2(
  tokenIn: Address,
  tokenOut: Address,
  amountIn: bigint,
  router: Address,
): Promise<void> {
  await publicClient.waitForTransactionReceipt({
    hash: await wallet.writeContract({
      address: tokenIn,
      abi: erc20Abi,
      functionName: "approve",
      args: [router, amountIn],
    }),
  });
  await publicClient.waitForTransactionReceipt({
    hash: await wallet.writeContract({
      address: router,
      abi: v2RouterAbi,
      functionName: "swapExactTokensForTokens",
      args: [amountIn, 0n, [tokenIn, tokenOut], wallet.account.address, deadline],
    }),
  });
}

async function executeSwap(
  pool: PoolRef,
  tokenIn: Address,
  tokenOut: Address,
  amountIn: bigint,
): Promise<void> {
  const router = ROUTERS[pool.venueId];
  if (!router) throw new Error(`no router configured for ${pool.venueId}`);
  if (pool.kind === "v3") {
    await swapV3(pool, tokenIn, tokenOut, amountIn, router);
  } else {
    await swapV2(tokenIn, tokenOut, amountIn, router);
  }
}

// Leg 1: USDC -> base on the buy pool.
await executeSwap(best.buyPool, TOKENS.USDC.address, market.base.address, best.amountIn);
const baseAfterBuy = await publicClient.readContract({
  address: market.base.address,
  abi: erc20Abi,
  functionName: "balanceOf",
  args: [wallet.account.address],
});

// Leg 2: base -> USDC on the sell pool.
await executeSwap(best.sellPool, market.base.address, TOKENS.USDC.address, baseAfterBuy);
const usdcEnd = await publicClient.readContract({
  address: TOKENS.USDC.address,
  abi: erc20Abi,
  functionName: "balanceOf",
  args: [wallet.account.address],
});
const usdcOut = usdcEnd - (usdcStart - best.amountIn);

const actual = computeCosts({
  amountIn: best.amountIn,
  usdcOut,
  premiumBps: result.aavePremiumBps,
  l1DataFeeUsd: COSTS.l1DataFeeUsd,
  slippageBps: COSTS.slippageBps,
  gasUsdc: gasCostUsdc(
    COSTS.gasUnits,
    result.gasPriceWei,
    BigInt(Math.round(result.ethPriceUsd * 1e8)),
  ),
});

console.log("\nQuote vs fork execution");
console.log(
  [
    ["", "QUOTED", "ACTUAL", "DIFF"],
    [
      `${market.base.symbol} out`,
      format(best.baseOut, market.base.decimals),
      format(baseAfterBuy, market.base.decimals),
      `${diffBps(best.baseOut, baseAfterBuy)} bps`,
    ],
    [
      "USDC out",
      format(best.usdcOut, 6),
      format(usdcOut, 6),
      `${diffBps(best.usdcOut, usdcOut)} bps`,
    ],
    ["gross USDC", format(best.grossUsdc, 6, 4), format(actual.grossUsdc, 6, 4), "—"],
    ["net USDC", format(best.netUsdc, 6, 4), format(actual.netUsdc, 6, 4), "—"],
  ]
    .map((row) => row.map((cell) => cell.padEnd(16)).join(""))
    .join("\n"),
);

const tolerance = 2;
if (
  Math.abs(diffBps(best.baseOut, baseAfterBuy)) > tolerance ||
  Math.abs(diffBps(best.usdcOut, usdcOut)) > tolerance
) {
  throw new Error(
    `fork output differs from the quote by more than ${tolerance} bps; investigate`,
  );
}

console.log("\nFork simulation matches the scanner quotes within 2 bps.");
console.log(
  `Route simulation only (no Aave loan): estimated net $${format(actual.netUsdc, 6, 4)} ` +
    `after premium $${format(actual.premiumUsdc, 6, 4)}, gas $${format(actual.gasUsdc, 6, 4)}, ` +
    `L1 $${format(actual.l1FeeUsdc, 6, 4)}, slippage buffer $${format(actual.slippageUsdc, 6, 4)}.`,
);

await connection.close();
