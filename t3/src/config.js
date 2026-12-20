// Environment configuration. Credentials come from the environment only —
// never from code, never logged, never returned by the API.
//
// Like AgentProof's EVM panel (NOT_DEPLOYED), the T3 integration reports an
// honest NOT_CONFIGURED state until the operator supplies real credentials.
// Nothing in this service simulates a live Terminal 3 connection.

const ENVS = ["sandbox", "testnet", "production"];

export function loadConfig(env = process.env) {
  const t3Env = env.T3_ENV || "testnet";
  if (!ENVS.includes(t3Env)) {
    throw new Error(`T3_ENV must be one of ${ENVS.join(", ")}`);
  }
  const config = {
    port: Number(env.PORT || 8787),
    t3Env,
    // Tenant/developer key claimed from terminal3.io/claim-page (shown once).
    tenantKey: env.T3N_API_KEY || null,
    orgDid: env.ORG_DID || null,
    agentDid: env.AGENT_DID || null,
    // Org-owned agent API key, shown once at createAgent time.
    agentApiKey: env.AGENT_API_KEY || null,
    // Registered vault contract id, e.g. z:<tenant-hex>:private-checks/contracts
    contractId: env.T3_CONTRACT_ID || null,
    contractVersion: env.T3_CONTRACT_VERSION || null,
    analyticsFile: env.T3_ANALYTICS_FILE || null,
  };
  config.status = statusOf(config);
  return config;
}

/**
 * CONFIGURED only when every value a live check needs is present.
 * Returns the names of missing variables (names are safe to expose;
 * values never are).
 */
export function statusOf(config) {
  const required = {
    T3N_API_KEY: config.tenantKey,
    ORG_DID: config.orgDid,
    AGENT_DID: config.agentDid,
    AGENT_API_KEY: config.agentApiKey,
    T3_CONTRACT_ID: config.contractId,
    T3_CONTRACT_VERSION: config.contractVersion,
  };
  const missing = Object.entries(required)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  return {
    state: missing.length === 0 ? "CONFIGURED" : "NOT_CONFIGURED",
    missing,
    environment: config.t3Env,
  };
}

export class NotConfiguredError extends Error {
  constructor(missing) {
    super(`Terminal 3 integration is NOT_CONFIGURED; missing: ${missing.join(", ")}`);
    this.name = "NotConfiguredError";
    this.code = "NOT_CONFIGURED";
    this.missing = missing;
  }
}

export function requireConfigured(config) {
  if (config.status.state !== "CONFIGURED") {
    throw new NotConfiguredError(config.status.missing);
  }
}
