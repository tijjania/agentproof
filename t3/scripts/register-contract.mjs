#!/usr/bin/env node
// Register the Private Checks vault contract + create its private map.
// Usage: T3N_API_KEY exported, then:
//   node scripts/register-contract.mjs <path-to-private_checks_vault.wasm>
// Prints T3_CONTRACT_ID (canonical z:<tid>:private-checks name),
// T3_CONTRACT_VERSION and the numeric contract_id. The numeric id is
// returned only by register — record it; there is no lookup later.
import { readFile } from "node:fs/promises";
import { loadConfig } from "../src/config.js";
import { authenticateSession, loadSdk } from "../src/t3-client.js";

const wasmPath = process.argv[2];
if (!wasmPath) { console.error("Usage: node scripts/register-contract.mjs <wasm-path>"); process.exit(1); }
const config = loadConfig();
if (!config.tenantKey) { console.error("T3N_API_KEY is not set."); process.exit(1); }

const { sdk, client, did } = await authenticateSession(config, config.tenantKey);
const tenant = new sdk.TenantClient({
  t3n: client, tenantDid: did,
  baseUrl: sdk.NODE_URLS[config.t3Env], environment: config.t3Env,
});
const version = process.env.T3_CONTRACT_VERSION || "0.1.0";
const wasm = new Uint8Array(await readFile(wasmPath));
const reg = await tenant.contracts.register({ tail: "private-checks", version, wasm });
console.log("Registered:", reg.name, "version", version, "contract_id", reg.contract_id);
try {
  await tenant.maps.create({
    tail: "vault", visibility: "private",
    writers: { only: [reg.contract_id] }, readers: { only: [reg.contract_id] },
  });
  console.log("Vault map created: private, contract-only read/write.");
} catch (e) {
  if (!String(e?.message || e).includes("already exists")) throw e;
  await tenant.maps.update("vault", {
    writers: { only: [reg.contract_id] }, readers: { only: [reg.contract_id] },
  });
  console.log("Vault map existed; ACL moved to new contract_id.");
}
console.log("\nSet in service env:");
console.log("T3_CONTRACT_ID=" + reg.name);
console.log("T3_CONTRACT_VERSION=" + version);
