import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import { configVariable, defineConfig } from "hardhat/config";
import "dotenv/config";

// Optional Arbitrum fork used by scripts/simulate-route.ts.
// Set FORK_BLOCK=<number> to pin a historical state.
const forkUrl = process.env.ARBITRUM_RPC_URL;
const forkBlock = Number(process.env.FORK_BLOCK ?? 0);

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin],
  chainDescriptors: {
    42161: {
      name: "Arbitrum One",
      chainType: "generic",
      hardforkHistory: {
        // EDR needs a mapping to execute forked calls on a historical block.
        // Arbitrum has been Cancun-compatible since the Dencun upgrade.
        cancun: { blockNumber: 0 },
      },
    },
  },
  solidity: {
    profiles: {
      default: {
        version: "0.8.39",
      },
      production: {
        version: "0.8.39",
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
    },
  },
  networks: {
    hardhatMainnet: {
      type: "edr-simulated",
      chainType: "l1",
    },
    hardhatOp: {
      type: "edr-simulated",
      chainType: "op",
    },
    hardhatArbitrum: {
      type: "edr-simulated",
      chainType: "generic",
      hardfork: "cancun",
      ...(forkUrl
        ? {
            forking: {
              url: forkUrl,
              ...(forkBlock > 0 ? { blockNumber: forkBlock } : {}),
            },
          }
        : {}),
    },
    arbitrumOne: {
      type: "http",
      chainType: "generic",
      url: configVariable("ARBITRUM_RPC_URL"),
      accounts: [configVariable("ARBITRUM_PRIVATE_KEY")],
    },
    arbitrumSepolia: {
      type: "http",
      chainType: "generic",
      url: configVariable("ARBITRUM_SEPOLIA_RPC_URL"),
      accounts: [configVariable("ARBITRUM_SEPOLIA_PRIVATE_KEY")],
    },
  },
});
