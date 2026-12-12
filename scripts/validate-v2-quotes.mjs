#!/usr/bin/env node
// Validate local V2 math against each router's getAmountsOut.
import { createPublicClient, http, parseAbi, formatUnits } from "viem";

const client = createPublicClient({ transport: http(process.env.ARBITRUM_RPC_URL) });

const USDC = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831";
const WETH = "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1";

const venues = [
  { name: "Uniswap V2", router: "0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24", factory: "0xf1D7CC64Fb4452F05c498126312eBE29f30Fbcf9" },
  { name: "Sushi V2", router: "0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506", factory: "0xc35DADB65012eC5796536bD9864eD8773aBc74C4" },
  { name: "Camelot V2", router: "0xc873fEcbd354f5A56E00E710B90EF4201db2448d", factory: "0x6EcCab422D763aC031210895C81787E87B43A652" },
];

const factoryAbi = parseAbi(["function getPair(address,address) view returns (address)"]);
const pairAbi = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function getReserves() view returns (uint112,uint112,uint32)",
]);
const routerAbi = parseAbi([
  "function getAmountsOut(uint256,address[]) view returns (uint256[])",
]);

function localOut(amountIn, reserveIn, reserveOut, feeBps = 30) {
  const feeFactor = 10_000n - BigInt(feeBps);
  const withFee = amountIn * feeFactor;
  return (withFee * reserveOut) / (reserveIn * 10_000n + withFee);
}

for (const venue of venues) {
  const pair = await client.readContract({
    address: venue.factory,
    abi: factoryAbi,
    functionName: "getPair",
    args: [USDC, WETH],
  });
  const [token0, token1, reserves] = await Promise.all([
    client.readContract({ address: pair, abi: pairAbi, functionName: "token0" }),
    client.readContract({ address: pair, abi: pairAbi, functionName: "token1" }),
    client.readContract({ address: pair, abi: pairAbi, functionName: "getReserves" }),
  ]);
  const usdcFirst = token0.toLowerCase() === USDC.toLowerCase();
  console.log(`\n${venue.name} (${pair})`);
  for (const amountUsdc of [10n, 50n, 100n]) {
    const amountIn = amountUsdc * 10n ** 6n;
    const amounts = await client.readContract({
      address: venue.router,
      abi: routerAbi,
      functionName: "getAmountsOut",
      args: [amountIn, [USDC, WETH]],
    });
    const routerOut = amounts[1];
    const reserveIn = usdcFirst ? reserves[0] : reserves[1];
    const reserveOut = usdcFirst ? reserves[1] : reserves[0];
    const ours = localOut(amountIn, reserveIn, reserveOut);
    const diffBps = routerOut === ours ? 0 : Number(((ours - routerOut) * 10_000n) / routerOut);
    console.log(
      `  ${amountUsdc} USDC -> router ${formatUnits(routerOut, 18)} | local ${formatUnits(ours, 18)} | diff ${diffBps} bps`,
    );
  }
}
