#!/usr/bin/env node
// Replace an agent whose API key was exposed: delete it, mint a fresh
// agent in the same org, fund it from the tenant balance.
// Usage: T3N_API_KEY, ORG_DID, OLD_AGENT_DID exported, then:
//   node scripts/rotate-agent.mjs
// New AGENT_API_KEY prints ONCE — store it, never paste it anywhere.
import { loadConfig } from "../src/config.js";
import { authenticateSession } from "../src/t3-client.js";

const config = loadConfig();
const oldAgent = process.env.OLD_AGENT_DID;
if (!config.tenantKey || !config.orgDid || !oldAgent) {
  console.error("Set T3N_API_KEY, ORG_DID and OLD_AGENT_DID first."); process.exit(1);
}
const { sdk, client } = await authenticateSession(config, config.tenantKey);
await client.deleteAgent(config.orgDid, oldAgent);
console.log("Old agent deleted:", oldAgent);
const agent = await client.createAgent(config.orgDid, "private-checks");
await client.fundAgent(agent.agentDid.value, sdk.toBaseUnits(300));
console.log("AGENT_DID  :", agent.agentDid.value);
console.log("\nAGENT_API_KEY (shown once — store it in your secret manager now, paste it nowhere):");
console.log(agent.apiKey);
