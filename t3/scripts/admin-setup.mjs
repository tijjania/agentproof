#!/usr/bin/env node
// One-time Terminal 3 admin setup for AgentProof Private Checks.
//
// Prerequisite: claim your developer API key at
// https://www.terminal3.io/claim-page (shown once) and export it —
// never paste it into chat, code, or a commit:
//   export T3N_API_KEY=...        # your key, from your secret store
//   export T3_ENV=testnet         # or sandbox / production
//   node scripts/admin-setup.mjs
//
// Creates (or reuses, via ORG_DID / AGENT_DID env) the organisation and the
// Private Checks agent, and funds the agent. If a new agent is minted, its
// API key is printed ONCE below: store it immediately as AGENT_API_KEY in
// your secret manager. This script never writes secrets to disk.

import { loadConfig } from "../src/config.js";
import { adminSetup } from "../src/t3-client.js";

const config = loadConfig();
if (!config.tenantKey) {
  console.error("T3N_API_KEY is not set. Claim a key at https://www.terminal3.io/claim-page and export it first.");
  process.exit(1);
}

const result = await adminSetup(config, {
  fundCredits: Number(process.env.T3_FUND_CREDITS || 300),
});

console.log("Tenant DID :", result.tenantDid);
console.log("ORG_DID    :", result.orgDid);
console.log("AGENT_DID  :", result.agentDid);
if (result.agentApiKey) {
  console.log("\nAGENT_API_KEY (shown once — store it in your secret manager now):");
  console.log(result.agentApiKey);
} else {
  console.log("\nExisting agent reused; no new API key was minted.");
}
console.log("\nNext: register the vault contract (see t3/contract/README.md), then set");
console.log("T3_CONTRACT_ID and T3_CONTRACT_VERSION and restart the service.");
