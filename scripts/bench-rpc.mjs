#!/usr/bin/env node
// Warm-latency benchmark for Arbitrum RPC endpoints.
// Measures eth_blockNumber round-trips (3 warmup + 20 samples) and prints
// min / p50 / p95 / max. Never prints API keys.
//
// Usage:
//   node --env-file=.env scripts/bench-rpc.mjs              # Alchemy (env)
//   node --env-file=.env scripts/bench-rpc.mjs public       # arb1.arbitrum.io
//   node --env-file=.env scripts/bench-rpc.mjs llama        # llamarpc
//   node --env-file=.env scripts/bench-rpc.mjs alchemy 40   # custom sample count

const ENDPOINTS = {
  alchemy: {
    label: "Alchemy (ARBITRUM_RPC_URL)",
    url: process.env.ARBITRUM_RPC_URL,
  },
  public: {
    label: "arb1.arbitrum.io (public)",
    url: "https://arb1.arbitrum.io/rpc",
  },
  llama: {
    label: "arbitrum.llamarpc.com (public)",
    url: "https://arbitrum.llamarpc.com",
  },
};

const name = (process.argv[2] ?? "alchemy").toLowerCase();
const samples = Number(process.argv[3] ?? 20);
const endpoint = ENDPOINTS[name];

if (!endpoint?.url) {
  console.error(
    `Unknown endpoint "${name}". Use: ${Object.keys(ENDPOINTS).join(", ")}` +
      (name === "alchemy" ? " (and set ARBITRUM_RPC_URL)" : ""),
  );
  process.exit(1);
}

async function blockNumber() {
  const startedAt = performance.now();
  const res = await fetch(endpoint.url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "eth_blockNumber",
      params: [],
    }),
  });
  const elapsed = performance.now() - startedAt;
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  const json = await res.json();
  if (json.error) throw new Error(`${json.error.code}: ${json.error.message}`);
  return { elapsed, block: Number(json.result) };
}

function percentile(sorted, p) {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

try {
  // Warm up TLS + connection pool.
  for (let i = 0; i < 3; i++) await blockNumber();

  const times = [];
  let block = 0;
  for (let i = 0; i < samples; i++) {
    const result = await blockNumber();
    times.push(result.elapsed);
    block = result.block;
  }

  times.sort((a, b) => a - b);
  const round = (n) => Math.round(n);

  console.log(`Endpoint: ${endpoint.label}`);
  console.log(`Block:    ${block}`);
  console.log(`Samples:  ${samples} (after 3 warmups)`);
  console.log(
    `Latency:  min ${round(times[0])} ms | p50 ${round(
      percentile(times, 50),
    )} ms | p95 ${round(percentile(times, 95))} ms | max ${round(
      times[times.length - 1],
    )} ms`,
  );
} catch (error) {
  console.error(`Benchmark failed: ${error.message}`);
  process.exit(1);
}
