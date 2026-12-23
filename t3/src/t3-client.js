// Terminal 3 integration layer, coded against @terminal3/t3n-sdk 5.49.0
// (verified against the installed package's type definitions on 2026-12-18)
// and the official docs at docs.terminal3.io.
//
// The SDK is imported dynamically so the pure core, analytics, landing page
// and tests run with zero dependencies installed. Every function that needs
// credentials fails with NotConfiguredError until the operator supplies them
// via the environment — this layer never simulates a live T3 connection.
//
// Why a separate Node service: the SDK ships a WASM component that can break
// under Next.js/Turbopack bundling (official Quickstart warning), so T3 calls
// stay out of the AgentProof Next.js frontend entirely.

import { NotConfiguredError, requireConfigured } from "./config.js";
import { validateRules } from "./profile.js";

let sdkPromise = null;
export function loadSdk() {
  sdkPromise ??= import("@terminal3/t3n-sdk");
  return sdkPromise;
}

/**
 * Authenticate a tenant (or any key-holding member) session.
 * `key` is the member's own key from the environment — for the developer
 * tenant that is T3N_API_KEY; for a data-owner grant script it is the
 * user's own key. The key signs locally and never leaves this process.
 * Returns { sdk, client, did } with did read back from the session.
 */
export async function authenticateSession(config, key) {
  if (!key) throw new NotConfiguredError(["T3N_API_KEY"]);
  const sdk = await loadSdk();
  sdk.setEnvironment(config.t3Env);
  const address = sdk.eth_get_address(key);
  const client = new sdk.T3nClient({
    baseUrl: sdk.NODE_URLS[config.t3Env],
    trustAnchor: await sdk.resolveTrustAnchor(config.t3Env),
    wasmComponent: await sdk.loadWasmComponent(),
    handlers: { EthSign: sdk.metamask_sign(address, undefined, key) },
  });
  await client.handshake();
  const did = await client.authenticate(sdk.createEthAuthInput(address));
  return { sdk, client, did: did.value };
}

/**
 * One-time admin setup: create the organisation, mint the Private Checks
 * agent, fund it. Idempotent-ish: reuses ORG_DID / AGENT_DID from config
 * when present instead of creating duplicates (createOrganisation is NOT
 * idempotent — every call makes a new org).
 *
 * The agent apiKey is returned ONCE by the SDK and cannot be recovered.
 * The caller (scripts/admin-setup.mjs) prints it for the operator to store
 * in their secret manager; it is never written to disk by this code.
 */
export async function adminSetup(config, { orgName = "AgentProof", agentName = "private-checks", fundCredits = 300 } = {}) {
  if (!config.tenantKey) throw new NotConfiguredError(["T3N_API_KEY"]);
  const { sdk, client, did: tenantDid } = await authenticateSession(config, config.tenantKey);

  let orgDid = config.orgDid;
  if (!orgDid) {
    const existing = (await client.myOrgs()).map((d) => d.value);
    orgDid = existing[0] || (await client.createOrganisation(orgName)).value;
  }

  let agentDid = config.agentDid;
  let agentApiKey = null;
  if (!agentDid) {
    // No initialCredits: that funds from the organisation's own balance,
    // which is zero for a new org and has no self-service top-up, so
    // creation fails with insufficient credit. Fund from the tenant's
    // own balance instead (official docs: create-organisation step 3).
    const agent = await client.createAgent(orgDid, agentName);
    agentDid = agent.agentDid.value;
    agentApiKey = agent.apiKey; // shown once — operator stores it, we do not
  }
  if (fundCredits > 0) {
    await client.fundAgent(agentDid, sdk.toBaseUnits(fundCredits));
  }

  return { tenantDid, orgDid, agentDid, agentApiKey };
}

/**
 * Data-owner grant: authorise the Private Checks agent to call ONLY the
 * `check` function on the vault contract. Must run on the data owner's own
 * authenticated session — the tenant/developer cannot grant on a user's
 * behalf. Scopes are read-only; no egress hosts (the vault makes no
 * outbound calls).
 */
export async function grantCheckAccess(config, userClient) {
  requireConfigured(config);
  const sdk = await loadSdk();
  return userClient.updateMemberDelegation({
    grantee: config.agentDid,
    contract_id: config.contractId,
    function: "check",
    scopes: sdk.readOnlyScopes(["vault"]),
  });
}

/** Data-owner revoke: drop every delegation this user made for the org. */
export async function revokeAccess(config, userClient) {
  if (!config.orgDid) throw new NotConfiguredError(["ORG_DID"]);
  // revokeMemberDelegationForOrg takes the org's tenant id; the SDK accepts
  // the org DID form used across the organisation APIs.
  return userClient.revokeMemberDelegationForOrg(config.orgDid);
}

/**
 * Run a check as the org-owned agent via stateless invoke(): the agent
 * presents its API key, names the data owner via pii_did, and the node
 * refuses unless that user granted `check`. Returns the contract's
 * { answers, self_attested } — booleans only.
 */
export async function invokeCheck(config, userDid, rules) {
  requireConfigured(config);
  const sdk = await loadSdk();
  const validRules = validateRules(rules);
  const result = await sdk.invoke({
    apiKey: config.agentApiKey,
    baseUrl: sdk.NODE_URLS[config.t3Env],
    request: {
      contract_id: config.contractId,
      contract_version: config.contractVersion,
      function_name: "check",
      pii_did: userDid,
      input: { rules: validRules },
    },
  });
  // Defence in depth: strip anything that is not a boolean answer, so a
  // contract bug can never leak raw profile values through this service.
  const answers = {};
  for (const [k, v] of Object.entries(result?.answers ?? {})) {
    if (typeof v === "boolean") answers[k] = v;
  }
  return { answers, self_attested: true };
}

/**
 * Traction proof from Terminal 3 itself: org activity log + signed usage
 * report. Requires an org-admin tenant session. This is the evidence the
 * grant judges cross-check against credits consumed across unique DIDs.
 */
export async function fetchTractionProof(config, { fromMs, toMs } = {}) {
  requireConfigured(config);
  const { sdk, client } = await authenticateSession(config, config.tenantKey);
  const activity = await client.getActivityLog({ limit: 200 });
  const now = Date.now();
  const usageClient = sdk.createUsageReportClientFromSession(
    client,
    sdk.NODE_URLS[config.t3Env],
  );
  const usage = await usageClient.getOrgUsageReport({
    orgDid: config.orgDid,
    fromMs: fromMs ?? now - 30 * 86_400_000,
    toMs: toMs ?? now,
  });
  return { activity, usage };
}
