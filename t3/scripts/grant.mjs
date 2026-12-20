#!/usr/bin/env node
// Data-owner grant / revoke, run with the USER's own key.
//
// Only the data owner can grant an agent access to their vault — this is
// the flow the onboarding UI will drive. For manual testing a user runs:
//   export T3N_USER_KEY=...   # the data owner's own key, never shared
//   export ORG_DID=... AGENT_DID=... T3_CONTRACT_ID=... T3_CONTRACT_VERSION=...
//   node scripts/grant.mjs grant     # allow the agent to run `check`
//   node scripts/grant.mjs revoke    # drop the delegation for the org
//
// The key signs locally and is never printed or stored.

import { loadConfig } from "../src/config.js";
import { authenticateSession, grantCheckAccess, revokeAccess } from "../src/t3-client.js";

const action = process.argv[2];
if (!["grant", "revoke"].includes(action)) {
  console.error("usage: node scripts/grant.mjs <grant|revoke>");
  process.exit(1);
}
const userKey = process.env.T3N_USER_KEY;
if (!userKey) {
  console.error("T3N_USER_KEY is not set (the data owner's own key).");
  process.exit(1);
}

const config = loadConfig();
const { client, did } = await authenticateSession(config, userKey);
console.log("Data owner DID:", did);

if (action === "grant") {
  await grantCheckAccess(config, client);
  console.log("Granted: agent may call `check` on the vault contract. Nothing else.");
} else {
  await revokeAccess(config, client);
  console.log("Revoked: delegation for the organisation dropped.");
}
