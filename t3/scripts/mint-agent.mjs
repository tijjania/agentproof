#!/usr/bin/env node
// Mint a fresh agent WITHOUT printing its key: the one-time AGENT_API_KEY
// is written straight into t3/.env (git-ignored), only the DID is printed.
// Optionally deletes OLD_AGENT_DID first (exposed-key rotation).
// Env: T3N_API_KEY, ORG_DID, optional OLD_AGENT_DID, T3_ENV.
import { readFile, writeFile } from "node:fs/promises";
import { loadConfig } from "../src/config.js";
import { authenticateSession } from "../src/t3-client.js";

const config = loadConfig();
if (!config.tenantKey || !config.orgDid) {
  console.error("Set T3N_API_KEY and ORG_DID first."); process.exit(1);
}
const { sdk, client } = await authenticateSession(config, config.tenantKey);
if (process.env.OLD_AGENT_DID) {
  try { await client.deleteAgent(config.orgDid, process.env.OLD_AGENT_DID); console.log("Old agent deleted."); }
  catch { console.log("Old agent already gone."); }
}
const agent = await client.createAgent(config.orgDid, "private-checks");
await client.fundAgent(agent.agentDid.value, sdk.toBaseUnits(300));

let env = "";
try { env = await readFile(new URL("../.env", import.meta.url), "utf8"); } catch {}
env = env.split("\n").filter((l) => !/^(AGENT_DID|AGENT_API_KEY)=/.test(l)).join("\n").trimEnd();
env += `\nAGENT_DID=${agent.agentDid.value}\nAGENT_API_KEY=${agent.apiKey}\n`;
await writeFile(new URL("../.env", import.meta.url), env, { mode: 0o600 });
console.log("AGENT_DID  :", agent.agentDid.value);
console.log("AGENT_API_KEY written to t3/.env (git-ignored), not printed.");
