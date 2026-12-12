/**
 * Deploy FlashArbExecutor.
 *
 * Defaults to the local fork/simulated network (safe). Deploying to a live
 * network requires the dedicated bot wallet key in .env AND an explicit
 * confirmation env var — mainnet spends are never implicit:
 *
 *   # fork rehearsal (no real tx):
 *   npx hardhat run --network hardhatArbitrum scripts/deploy-executor.ts
 *
 *   # live (only with explicit approval):
 *   $env:DEPLOY_CONFIRM='yes'
 *   npx hardhat run --network arbitrumOne scripts/deploy-executor.ts
 *
 * After deploying, verify the source on Arbiscan ("Verify and Publish")
 * using the constructor argument printed below (Aave V3 Pool address).
 */
import { network } from "hardhat";
import { AAVE } from "../bot/src/config.ts";

const LIVE_NETWORKS = new Set(["arbitrumOne", "arbitrumSepolia"]);
function parseNetworkName(): string | undefined {
  const eq = process.argv.find((a) => a.startsWith("--network="));
  if (eq) return eq.split("=")[1];
  const idx = process.argv.indexOf("--network");
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}
const networkName = parseNetworkName();

if (networkName && LIVE_NETWORKS.has(networkName)) {
  if (process.env.DEPLOY_CONFIRM !== "yes") {
    console.error(
      `Refusing to deploy to live network "${networkName}" without DEPLOY_CONFIRM=yes.\n` +
        "Mainnet deployment needs explicit user approval first (see docs/PLAN.md hard rules).",
    );
    process.exit(1);
  }
  console.log(`Live deploy confirmed for ${networkName}.`);
}

const connection = await network.create(networkName);
const { viem } = connection;
const [wallet] = await viem.getWalletClients();
const publicClient = await viem.getPublicClient();
const chainId = await publicClient.getChainId();

const executor = await viem.deployContract("FlashArbExecutor", [AAVE.pool]);

console.log("\nFlashArbExecutor deployed");
console.log(`  network:  ${networkName ?? "(default)"} (chainId ${chainId})`);
console.log(`  address:  ${executor.address}`);
console.log(`  owner:    ${wallet.account.address}`);
console.log(`  pool arg: ${AAVE.pool}`);
console.log("\nVerify on Arbiscan: Contract -> Verify and Publish, paste the");
console.log("constructor argument above, compiler v0.8.39 (optimizer off for dev build).");
