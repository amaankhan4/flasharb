import {
  decodeAbiParameters,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { multicall3Abi } from "./abis.ts";
import { MULTICALL3 } from "./config.ts";

export interface Call3 {
  target: Address;
  allowFailure: boolean;
  callData: Hex;
}

export interface CallResult {
  success: boolean;
  returnData: Hex;
}

export interface DecodeTask {
  call: Call3;
  /** Applies one result. Must not throw for an expected failed call. */
  decode: (result: CallResult) => void;
}

export function call3(
  target: Address,
  callData: Hex,
  allowFailure = true,
): Call3 {
  return { target, allowFailure, callData };
}

/** One JSON-RPC round-trip for every call in the list. */
export async function aggregate3(
  client: PublicClient,
  calls: Call3[],
  blockNumber?: bigint,
): Promise<readonly CallResult[]> {
  if (calls.length === 0) return [];
  const results = await client.readContract({
    address: MULTICALL3,
    abi: multicall3Abi,
    functionName: "aggregate3",
    args: [calls],
    blockNumber,
  });
  return results as readonly CallResult[];
}

/** Runs tasks, decodes results in order, and returns the same array. */
export async function runTasks(
  client: PublicClient,
  tasks: DecodeTask[],
  blockNumber?: bigint,
): Promise<readonly CallResult[]> {
  const results = await aggregate3(
    client,
    tasks.map((task) => task.call),
    blockNumber,
  );
  results.forEach((result, index) => tasks[index].decode(result));
  return results;
}

export function decodeUint256(data: Hex): bigint {
  if (data === "0x") throw new Error("empty return data");
  return decodeAbiParameters([{ type: "uint256" }], data)[0];
}

export function decodeAddress(data: Hex): Address {
  if (data === "0x") throw new Error("empty return data");
  return decodeAbiParameters([{ type: "address" }], data)[0];
}

export function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function addressKey(address: string): string {
  return address.toLowerCase();
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
