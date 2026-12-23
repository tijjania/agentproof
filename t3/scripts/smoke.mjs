#!/usr/bin/env node
// End-to-end smoke test with the operator's own DID as data owner:
// store -> grant agent `check` only -> agent invoke -> revoke -> forget.
// Env: T3N_API_KEY, ORG_DID, AGENT_DID, AGENT_API_KEY,
//      T3_CONTRACT_ID, T3_CONTRACT_VERSION, T3_ENV.
// Keys sign locally / via invoke; nothing secret is printed.
import { readFileSync } from "node:fs";
try { for (const l of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = l.match(/^([A-Z_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
} } catch {}
import { loadConfig, requireConfigured } from "../src/config.js";
import { authenticateSession, grantCheckAccess, revokeAccess, invokeCheck } from "../src/t3-client.js";

const config = loadConfig();
requireConfigured(config);
const { sdk, client, did } = await authenticateSession(config, config.tenantKey);
console.log("Data owner DID:", did);
const tenant = new sdk.TenantClient({
  t3n: client, tenantDid: did,
  baseUrl: sdk.NODE_URLS[config.t3Env], environment: config.t3Env,
});
const tail = config.contractId.split(":").slice(2).join(":");
const profile = { country: "NG", date_of_birth: "2000-06-15", kyc_status: "complete", income_band: "1000_5000" };

console.log("store :", await tenant.contracts.execute(tail, {
  version: config.contractVersion, functionName: "store", input: profile,
}));
await grantCheckAccess(config, client);
console.log("grant : agent may call check only");
const result = await invokeCheck(config, did, { min_age: 18, country_in: ["NG"], kyc_complete: true });
console.log("check :", JSON.stringify(result));
await revokeAccess(config, client);
console.log("revoke: delegation dropped");
console.log("forget:", await tenant.contracts.execute(tail, {
  version: config.contractVersion, functionName: "forget", input: {},
}));
console.log("SMOKE OK");
