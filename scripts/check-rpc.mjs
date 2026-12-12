#!/usr/bin/env node
// Read-only RPC health check. Never prints the RPC URL (it contains an API key).
//
// Usage:
//   node --env-file=.env scripts/check-rpc.mjs
//   node --env-file=.env scripts/check-rpc.mjs --sepolia

const useSepolia = process.argv.includes("--sepolia");
const envKey = useSepolia ? "ARBITRUM_SEPOLIA_RPC_URL" : "ARBITRUM_RPC_URL";
const rpcUrl = process.env[envKey];

if (!rpcUrl) {
  console.error(`Missing ${envKey}. Copy .env.example to .env and set it.`);
  process.exit(1);
}

const EXPECTED = {
  42161: "Arbitrum One",
  421614: "Arbitrum Sepolia",
};

async function rpc(method, params = []) {
  const startedAt = performance.now();
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const ms = Math.round(performance.now() - startedAt);

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText} (${method})`);
  }

  const json = await res.json();
  if (json.error) {
    throw new Error(`${method}: ${json.error.code} ${json.error.message}`);
  }

  return { result: json.result, ms };
}

const chain = await rpc("eth_chainId");
const chainId = Number(chain.result);
const block = await rpc("eth_blockNumber");
const blockNumber = Number(block.result);
const gas = await rpc("eth_gasPrice");
const gasPriceGwei = Number(BigInt(gas.result)) / 1e9;
const latest = await rpc("eth_getBlockByNumber", ["latest", false]);

console.log(
  `RPC:          ${EXPECTED[chainId] ?? "unknown chain"} (chainId ${chainId})`,
);
console.log(
  `Latest block: ${blockNumber} (${new Date(
    Number(latest.result.timestamp) * 1000,
  ).toISOString()})`,
);
console.log(`Gas price:    ${gasPriceGwei.toFixed(4)} gwei`);
console.log(
  `Latency:      chainId ${chain.ms} ms, blockNumber ${block.ms} ms`,
);

if (!EXPECTED[chainId]) {
  console.error("Unexpected chain id for this network.");
  process.exit(1);
}
