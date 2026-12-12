/**
 * M3 fork test: full Aave flash loan + executor strategy on a real Arbitrum
 * fork. Steps:
 *   1. Deploy FlashArbExecutor against the real Aave V3 pool.
 *   2. Negative case: a normal-priced cycle with minProfit must revert
 *      (InsufficientProfit) — losing loans can never execute.
 *   3. Whale move: dump WETH into the shallow Uniswap V3 0.01% pool to push
 *      its price down (creates a real, fork-local dislocation).
 *   4. Positive case: borrow 1,000 USDC, buy cheap WETH on the 0.01% pool,
 *      sell on the deep 0.05% pool. Must succeed and retain profit.
 *
 * Fork-only: nothing is sent to mainnet. Exits non-zero on any failure.
 *
 * Usage:
 *   npm run test:fork
 *   $env:FORK_BLOCK='532600000'; npm run test:fork
 */
import { network } from "hardhat";
import { formatUnits, parseAbi, parseEther, parseUnits, type Address } from "viem";
import { erc20Abi } from "../bot/src/abis.ts";
import { AAVE, ROUTERS, TOKENS } from "../bot/src/config.ts";
import { encodeStrategyParams } from "../bot/src/executor-params.ts";

const USDC = TOKENS.USDC.address;
const WETH = TOKENS.WETH.address;
const UNI_V3_ROUTER = ROUTERS["uniswap-v3"];
const LOAN = parseUnits("1000", 6);
const MIN_PROFIT = parseUnits("1", 6);
const WHALE_WETH = parseEther("0.5");

const executorAbi = parseAbi([
  "function requestFlashLoan(address asset, uint256 amount, bytes params) external",
  "function paused() view returns (bool)",
  "error InsufficientProfit(uint256 actualOut, uint256 requiredOut)",
  "error DeadlinePassed()",
  "error IsPaused()",
]);
const wethAbi = parseAbi([
  "function deposit() payable",
  "function balanceOf(address) view returns (uint256)",
]);
const v3RouterAbi = parseAbi([
  "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
]);

function check(label: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) process.exitCode = 1;
}

const connection = await network.create("hardhatArbitrum");
const { viem, networkHelpers } = connection;
const publicClient = await viem.getPublicClient();
const [wallet] = await viem.getWalletClients();

const block = await publicClient.getBlock();
console.log(`Fork block: ${block.number} (timestamp ${block.timestamp})`);

const executor = await viem.deployContract("FlashArbExecutor", [AAVE.pool]);
console.log(`Executor deployed at ${executor.address}`);
check("executor not paused", (await executor.read.paused()) === false);

const deadline = block.timestamp + 3600n;
const params = encodeStrategyParams({
  baseToken: WETH,
  buyRouter: UNI_V3_ROUTER,
  buyFee: 100, // Uniswap V3 0.01% (whale-dumped pool)
  buyIsV3: true,
  sellRouter: UNI_V3_ROUTER,
  sellFee: 500, // Uniswap V3 0.05% (deep pool)
  sellIsV3: true,
  minProfit: MIN_PROFIT,
  deadline,
});

async function tryLoan(label: string): Promise<boolean> {
  try {
    await publicClient.simulateContract({
      address: executor.address,
      abi: executorAbi,
      functionName: "requestFlashLoan",
      args: [USDC, LOAN, params],
      account: wallet.account.address,
    });
    console.log(`${label}: simulation succeeded`);
    return true;
  } catch (error) {
    const e = error as { shortMessage?: string; message?: string; cause?: { message?: string } };
    console.log(`${label}: simulation reverted: ${e.cause?.message ?? e.shortMessage ?? e.message}`);
    return false;
  }
}

// 1. Negative case: no dislocation yet, cycle must lose -> revert.
const negativeOk = !(await tryLoan("negative case (expect revert)"));
check("losing cycle reverts before execution", negativeOk);

// 2. Whale move: wrap ETH and dump WETH into the 0.01% pool.
await networkHelpers.setBalance(wallet.account.address, parseEther("200"));
await publicClient.waitForTransactionReceipt({
  hash: await wallet.writeContract({
    address: WETH,
    abi: wethAbi,
    functionName: "deposit",
    value: WHALE_WETH,
  }),
});
await publicClient.waitForTransactionReceipt({
  hash: await wallet.writeContract({
    address: WETH,
    abi: erc20Abi,
    functionName: "approve",
    args: [UNI_V3_ROUTER, WHALE_WETH],
  }),
});
const whaleHash = await wallet.writeContract({
  address: UNI_V3_ROUTER,
  abi: v3RouterAbi,
  functionName: "exactInputSingle",
  args: [
    {
      tokenIn: WETH,
      tokenOut: USDC,
      fee: 100,
      recipient: wallet.account.address,
      deadline,
      amountIn: WHALE_WETH,
      amountOutMinimum: 0n,
      sqrtPriceLimitX96: 0n,
    },
  ],
});
const whaleReceipt = await publicClient.waitForTransactionReceipt({ hash: whaleHash });
check("whale dump executed on fork", whaleReceipt.status === "success");

// 3. Positive case: simulation must now pass, then send for real (on fork).
const positiveSim = await tryLoan("positive case simulation");
check("dislocated cycle simulates profitably", positiveSim);

if (positiveSim) {
  const hash = await wallet.writeContract({
    address: executor.address,
    abi: executorAbi,
    functionName: "requestFlashLoan",
    args: [USDC, LOAN, params],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  check("flash loan + swaps + repay succeeded", receipt.status === "success");

  const executorUsdc = await publicClient.readContract({
    address: USDC,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [executor.address],
  });
  const profitUsd = formatUnits(executorUsdc, 6);
  check(
    "executor retained profit >= minProfit",
    executorUsdc >= MIN_PROFIT,
    `profit $${profitUsd} USDC (minProfit $${formatUnits(MIN_PROFIT, 6)})`,
  );
}

console.log(
  process.exitCode ? "\nFORK TEST FAILED" : "\nFORK TEST PASSED (full flash loan on Arbitrum fork)",
);
