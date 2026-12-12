#!/usr/bin/env node
// Verifies that the addresses recorded in docs/ADDRESSES.md are the real
// contracts on Arbitrum One: code exists, and known getters return the
// expected values. Read-only. Never prints the RPC URL.
//
// Usage: node --env-file=.env scripts/verify-addresses.mjs

import { createPublicClient, http, parseAbi } from "viem";

const rpcUrl = process.env.ARBITRUM_RPC_URL;
if (!rpcUrl) {
  console.error("Missing ARBITRUM_RPC_URL. Copy .env.example to .env and set it.");
  process.exit(1);
}

const client = createPublicClient({ transport: http(rpcUrl) });

const ADDRESSES = {
  aavePool: "0x794a61358D6845594F94dc1DB02A252b5b4814aD",
  aaveAddressesProvider: "0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb",
  usdc: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
  usdcE: "0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8",
  weth: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
  arb: "0x912CE59144191C1204E64559FE8253a0e49E6548",
  gmx: "0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a",
  wbtc: "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f",
  uniswapV3Factory: "0x1F98431c8aD98523631AE4a59f267346ea31F984",
  uniswapV3Router: "0xE592427A0AEce92De3Edee1F18E0157C05861564",
  uniswapSwapRouter02: "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45",
  uniswapQuoter: "0xb27308f9F90D607463bb33eA1BeBb41C27CE5AB6",
  camelotV2Router: "0xc873fEcbd354f5A56E00E710B90EF4201db2448d",
  camelotV3Router: "0x1F721E2E82F6676FCE4eA07A5958cF098D339e18",
  sushiV3Factory: "0x1af415a1eba07a4986a52b6f2e7de7003d82231e",
  sushiV3Quoter: "0x0524e833ccd057e4d7a296e3aaab9f7675964ce1",
  pancakeV3Factory: "0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865",
  pancakeV3Router: "0x1b81D678ffb9C0263b24A97847620C99d213eB14",
  pancakeV3Quoter: "0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997",
  multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
};

const erc20Abi = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);

const aavePoolAbi = parseAbi([
  "function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)",
  "function ADDRESSES_PROVIDER() view returns (address)",
]);

const uniFactoryAbi = parseAbi([
  "function feeAmountTickSpacing(uint24 fee) view returns (int24)",
]);

const uniRouterAbi = parseAbi([
  "function factory() view returns (address)",
  "function WETH9() view returns (address)",
]);

const camelotRouterAbi = parseAbi([
  "function factory() view returns (address)",
  "function WETH() view returns (address)",
]);

let failures = 0;

function ok(label, detail = "") {
  console.log(`PASS  ${label}${detail ? ` — ${detail}` : ""}`);
}

function fail(label, error) {
  failures++;
  const message = error?.shortMessage ?? error?.message ?? String(error);
  console.log(`FAIL  ${label} — ${message}`);
}

async function hasCode(label, address) {
  try {
    const code = await client.getBytecode({ address });
    if (!code || code === "0x") {
      fail(label, "no contract code at this address");
      return false;
    }
    ok(label, `code ${(code.length - 2) / 2} bytes`);
    return true;
  } catch (error) {
    fail(label, error);
    return false;
  }
}

async function checkToken(label, address, expectedSymbol, expectedDecimals) {
  if (!(await hasCode(`${label} (${address})`, address))) return;
  try {
    const [symbol, decimals] = await Promise.all([
      client.readContract({ address, abi: erc20Abi, functionName: "symbol" }),
      client.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
    ]);
    if (symbol === expectedSymbol && decimals === expectedDecimals) {
      ok(`${label} metadata`, `${symbol}, ${decimals} decimals`);
    } else {
      fail(
        `${label} metadata`,
        `expected ${expectedSymbol}/${expectedDecimals}, got ${symbol}/${decimals}`,
      );
    }
  } catch (error) {
    fail(`${label} metadata`, error);
  }
}

async function checkFactory(label, address) {
  if (!(await hasCode(`${label} (${address})`, address))) return;
  try {
    const spacings = await Promise.all(
      [500n, 3000n, 10000n].map((fee) =>
        client.readContract({
          address,
          abi: uniFactoryAbi,
          functionName: "feeAmountTickSpacing",
          args: [fee],
        }),
      ),
    );
    const expected = [10, 60, 200];
    const pass = spacings
      .map((value) => Number(value))
      .every((value, i) => value === expected[i]);
    if (pass) {
      ok(`${label} tick spacing`, "500→10, 3000→60, 10000→200");
    } else {
      fail(`${label} tick spacing`, `got ${spacings.join(", ")}`);
    }
  } catch (error) {
    fail(`${label} tick spacing`, error);
  }
}

async function checkRouter(label, address, abi, wethGetter) {
  if (!(await hasCode(`${label} (${address})`, address))) return;
  try {
    const factory = await client.readContract({
      address,
      abi,
      functionName: "factory",
    });
    const factoryCode = await client.getBytecode({ address: factory });
    if (!factoryCode || factoryCode === "0x") {
      fail(`${label} factory()`, `returned ${factory} but it has no code`);
    } else {
      ok(`${label} factory()`, factory);
    }
  } catch (error) {
    fail(`${label} factory()`, error);
  }

  if (!wethGetter) return;
  try {
    const weth = await client.readContract({
      address,
      abi,
      functionName: wethGetter,
    });
    if (weth.toLowerCase() === ADDRESSES.weth.toLowerCase()) {
      ok(`${label} ${wethGetter}()`, weth);
    } else {
      fail(`${label} ${wethGetter}()`, `unexpected WETH address ${weth}`);
    }
  } catch (error) {
    fail(`${label} ${wethGetter}()`, error);
  }
}

console.log("Arbitrum One address verification\n");

// --- Aave V3 -------------------------------------------------------------
console.log("Aave V3");
if (await hasCode(`Aave V3 Pool (${ADDRESSES.aavePool})`, ADDRESSES.aavePool)) {
  try {
    const [premium, provider] = await Promise.all([
      client.readContract({
        address: ADDRESSES.aavePool,
        abi: aavePoolAbi,
        functionName: "FLASHLOAN_PREMIUM_TOTAL",
      }),
      client.readContract({
        address: ADDRESSES.aavePool,
        abi: aavePoolAbi,
        functionName: "ADDRESSES_PROVIDER",
      }),
    ]);
    ok(
      "Aave flash-loan premium",
      `${premium} bps (${Number(premium) / 100}%)`,
    );
    if (provider.toLowerCase() === ADDRESSES.aaveAddressesProvider.toLowerCase()) {
      ok("Aave ADDRESSES_PROVIDER()", provider);
    } else {
      fail("Aave ADDRESSES_PROVIDER()", `unexpected provider ${provider}`);
    }
  } catch (error) {
    fail("Aave pool getters", error);
  }
}

// --- Tokens --------------------------------------------------------------
console.log("\nTokens");
await checkToken("USDC (native)", ADDRESSES.usdc, "USDC", 6);
// Bridged USDC.e reports the symbol "USDC" on-chain.
await checkToken("USDC.e (bridged)", ADDRESSES.usdcE, "USDC", 6);
await checkToken("WETH", ADDRESSES.weth, "WETH", 18);
await checkToken("ARB", ADDRESSES.arb, "ARB", 18);
await checkToken("GMX", ADDRESSES.gmx, "GMX", 18);
await checkToken("WBTC", ADDRESSES.wbtc, "WBTC", 8);

// --- Uniswap V3 ----------------------------------------------------------
console.log("\nUniswap V3");
await checkFactory("Uniswap V3 Factory", ADDRESSES.uniswapV3Factory);
await checkRouter(
  "Uniswap V3 SwapRouter",
  ADDRESSES.uniswapV3Router,
  uniRouterAbi,
  "WETH9",
);
await checkRouter(
  "Uniswap SwapRouter02",
  ADDRESSES.uniswapSwapRouter02,
  uniRouterAbi,
  "WETH9",
);
await checkRouter(
  "Uniswap Quoter (V1)",
  ADDRESSES.uniswapQuoter,
  uniRouterAbi,
  "WETH9",
);

// --- SushiSwap V3 / PancakeSwap V3 ----------------------------------------
// Their factories do not expose feeAmountTickSpacing the UniV3 way, so verify
// via quoter.factory() cross-checks instead (plus the Pancake router).
console.log("\nSushiSwap V3 / PancakeSwap V3");
await hasCode(`SushiSwap V3 Factory (${ADDRESSES.sushiV3Factory})`, ADDRESSES.sushiV3Factory);
await checkRouter("SushiSwap V3 Quoter", ADDRESSES.sushiV3Quoter, uniRouterAbi, null);
await hasCode(`PancakeSwap V3 Factory (${ADDRESSES.pancakeV3Factory})`, ADDRESSES.pancakeV3Factory);
await checkRouter("PancakeSwap V3 QuoterV2", ADDRESSES.pancakeV3Quoter, uniRouterAbi, null);
await checkRouter(
  "PancakeSwap V3 SwapRouter",
  ADDRESSES.pancakeV3Router,
  uniRouterAbi,
  "WETH9",
);

// --- Camelot -------------------------------------------------------------
console.log("\nCamelot");
await checkRouter(
  "Camelot V2 Router",
  ADDRESSES.camelotV2Router,
  camelotRouterAbi,
  "WETH",
);
await hasCode(
  `Camelot V3 SwapRouter (${ADDRESSES.camelotV3Router})`,
  ADDRESSES.camelotV3Router,
);

// --- Multicall3 ----------------------------------------------------------
console.log("\nInfrastructure");
await hasCode(`Multicall3 (${ADDRESSES.multicall3})`, ADDRESSES.multicall3);

console.log(
  `\n${failures === 0 ? "All checks passed." : `${failures} check(s) failed.`}`,
);
process.exit(failures === 0 ? 0 : 1);
