// Typed API client for the AgentProof FastAPI backend.
// Base: NEXT_PUBLIC_API_URL (default http://localhost:8000/api/v1)
// Auth: Bearer JWT from EIP-191 wallet verification, or X-API-Key for ingest.

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

export type AgentStatus = "active" | "suspended" | "revoked" | "pending";
export type RiskLevel = "low" | "medium" | "high" | "critical";
export type Severity = "info" | "warning" | "critical";
export type ActivityStatus =
  | "logged"
  | "pending_approval"
  | "approved"
  | "rejected"
  | "anchored";
export type AnchorStatus = "pending" | "checkpointed" | "broadcast" | "failed";

export interface Agent {
  id: string;
  name: string;
  description: string;
  owner_wallet: string;
  agent_wallet: string;
  public_key?: string | null;
  category: string;
  status: AgentStatus;
  reputation_score: number;
  risk_level: RiskLevel;
  approval_threshold: number;
  owners: string[];
  metadata?: Record<string, unknown>;
  created_at: string;
  verified_at?: string | null;
}

export interface Activity {
  id: string;
  agent_id: string;
  action_type: string;
  description: string;
  payload_hash: string;
  prev_hash: string;
  record_hash: string;
  severity: Severity;
  requires_approval: boolean;
  status: ActivityStatus;
  created_at: string;
}

export interface Anchor {
  id: string;
  activity_id: string;
  record_hash: string;
  me_block_height: number | null;
  me_block_hash: string | null;
  tx_hash: string | null;
  status: AnchorStatus;
  created_at: string;
}

export interface Approval {
  id: string;
  agent_id: string;
  activity_id?: string | null;
  title: string;
  description: string;
  requested_by: string;
  threshold: number;
  status: "pending" | "approved" | "rejected" | "expired";
  created_at: string;
  votes: { voter: string; decision: "approve" | "reject"; signature?: string | null; created_at: string }[];
}

export interface Reputation {
  agent_id: string;
  score: number;
  verified_actions: number;
  flagged_actions: number;
  approvals_granted: number;
  approvals_denied: number;
  last_computed: string;
}

export interface RiskAlert {
  id: string;
  agent_id: string;
  level: RiskLevel;
  rule: string;
  message: string;
  created_at: string;
  acknowledged: boolean;
}

export interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  owner_wallet: string;
  scopes: string[];
  created_at: string;
  last_used_at?: string | null;
}

export interface EvmStatus {
  network: string;
  chain_id: number;
  configured: boolean;
  deployment_status: string;
  activity_anchor_address: string | null;
  service_wallet_address: string | null;
  service_wallet_balance_wei: string | null;
  rpc_reachable: boolean;
  rpc_chain_id: number | null;
  latest_block_number: number | null;
  note: string;
}

export interface MetaEarthStatus {
  chain_id: string;
  latest_block_height: number;
  latest_block_hash: string;
  latest_block_time: string;
  catching_up: boolean;
  node_moniker: string;
  app_version: string;
  rpc_url: string;
  rest_url: string;
  explorer_url: string;
}

export interface AnalyticsOverview {
  total_agents: number;
  active_agents: number;
  total_activities: number;
  anchored_count: number;
  pending_approvals: number;
  critical_alerts: number;
  avg_reputation: number;
  activities_by_day: { date: string; count: number }[];
  risk_breakdown: Record<string, number>;
}

export interface PublicVerification {
  agent: Agent;
  reputation: Reputation;
  recent_activities: Activity[];
}

export const EXPLORER_URL = "https://www.explorer-testnet.me";
export const CHAIN_ID = "mechain_400-1";

export function buildApprovalVoteMessage(
  approvalId: string,
  agentId: string,
  decision: "approve" | "reject",
  voterWallet: string,
): string {
  return [
    "AgentProof approval vote",
    `Approval ID: ${approvalId}`,
    `Agent ID: ${agentId}`,
    `Decision: ${decision}`,
    `Voter: ${voterWallet.toLowerCase()}`,
    `Network: ${CHAIN_ID}`,
  ].join("\n");
}

function token(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("agentproof_token");
}

export function setToken(t: string | null) {
  if (typeof window === "undefined") return;
  if (t) localStorage.setItem("agentproof_token", t);
  else localStorage.removeItem("agentproof_token");
}

export function getWallet(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("agentproof_wallet");
}

export function setWallet(w: string | null) {
  if (typeof window === "undefined") return;
  if (w) localStorage.setItem("agentproof_wallet", w);
  else localStorage.removeItem("agentproof_wallet");
  window.dispatchEvent(new Event("agentproof:wallet-change"));
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string>),
  };
  const t = token();
  if (t) headers["Authorization"] = `Bearer ${t}`;
  const res = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      if (body?.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* keep statusText */
    }
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => reqRoot<{ status: string; version: string; db: string; metaearth: { reachable: boolean; chain_id: string; latest_block_height: number | null } }>("/health"),
  metaearthStatus: () => req<MetaEarthStatus>("/metaearth/status"),
  nonce: (wallet_address: string) =>
    req<{ nonce: string; message: string }>("/auth/nonce", { method: "POST", body: JSON.stringify({ wallet_address }) }),
  verify: (wallet_address: string, message: string, signature: string) =>
    req<{ access_token: string; token_type: string }>("/auth/verify", {
      method: "POST",
      body: JSON.stringify({ wallet_address, message, signature }),
    }),
  me: () => req<{ wallet_address: string; display_name?: string | null; role: string }>("/auth/me"),
  listAgents: (params?: { status?: string; search?: string; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.status) q.set("status", params.status);
    if (params?.search) q.set("search", params.search);
    q.set("limit", String(params?.limit ?? 50));
    return req<Agent[]>(`/agents?${q.toString()}`);
  },
  getAgent: (id: string) => req<Agent>(`/agents/${id}`),
  createAgent: (body: { name: string; description: string; agent_wallet: string; public_key?: string; category: string; approval_threshold: number; owners: string[] }) =>
    req<Agent>("/agents", { method: "POST", body: JSON.stringify(body) }),
  updateAgent: (id: string, body: Partial<Agent>) =>
    req<Agent>(`/agents/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  verifyOwnership: (id: string, message: string, signature: string) =>
    req<Agent>(`/agents/${id}/verify-ownership`, { method: "POST", body: JSON.stringify({ message, signature }) }),
  listAgentActivities: (id: string) => req<Activity[]>(`/agents/${id}/activities`),
  logActivity: (agentId: string, body: { action_type: string; description: string; severity: Severity; requires_approval: boolean; payload?: Record<string, unknown> }, apiKey?: string) => {
    const headers: Record<string, string> = {};
    if (apiKey) headers["X-API-Key"] = apiKey;
    return req<Activity>(`/agents/${agentId}/activities`, { method: "POST", headers, body: JSON.stringify(body) });
  },
  listActivities: (params?: { agent_id?: string; severity?: string; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.agent_id) q.set("agent_id", params.agent_id);
    if (params?.severity) q.set("severity", params.severity);
    q.set("limit", String(params?.limit ?? 50));
    return req<Activity[]>(`/activities?${q.toString()}`);
  },
  anchorActivity: (id: string) => req<Anchor>(`/activities/${id}/anchor`, { method: "POST" }),
  // Real EVM anchoring (ActivityAnchor on Meta Earth EVM Testnet,
  // chain ID 400). Separate from the Hub checkpoint above; the
  // backend returns 503 until contracts are deployed and configured.
  anchorActivityEvm: (id: string) =>
    req<import("./evm-anchor").EvmAnchor>(`/activities/${id}/anchor/evm`, { method: "POST" }),
  getEvmAnchor: (id: string) =>
    req<import("./evm-anchor").EvmAnchor | null>(`/activities/${id}/anchor/evm`),
  evmStatus: () => req<EvmStatus>("/blockchain/evm/status"),
  listEvmTransactions: (limit = 50) =>
    req<{ evm_anchors: import("./evm-anchor").EvmAnchor[] }>(`/blockchain/evm/transactions?limit=${limit}`),
  verifyActivity: (id: string) => req<{ valid: boolean; record_hash: string; payload_hash: string }>(`/activities/${id}/verify`),
  getReputation: (agentId: string) => req<Reputation>(`/agents/${agentId}/reputation`),
  recomputeReputation: (agentId: string) => req<Reputation>(`/agents/${agentId}/reputation/recompute`, { method: "POST" }),
  listApprovals: (status?: string) => req<Approval[]>(`/approvals${status ? `?status=${status}` : ""}`),
  createApproval: (body: { agent_id: string; activity_id?: string; title: string; description: string; threshold?: number }) =>
    req<Approval>("/approvals", { method: "POST", body: JSON.stringify(body) }),
  voteApproval: (id: string, decision: "approve" | "reject", signature: string) =>
    req<Approval>(`/approvals/${id}/vote`, { method: "POST", body: JSON.stringify({ decision, signature }) }),
  listRiskAlerts: (agentId?: string) => req<RiskAlert[]>(`/risk/alerts${agentId ? `?agent_id=${agentId}` : ""}`),
  acknowledgeAlert: (id: string) => req<RiskAlert>(`/risk/alerts/${id}/acknowledge`, { method: "POST" }),
  analyticsOverview: () => req<AnalyticsOverview>("/analytics/overview"),
  verifyPublic: (agentId: string) => req<PublicVerification>(`/verify/${agentId}`),
  listTransactions: (limit = 50) => req<{ anchors: Anchor[]; latest_block_height: number | null; latest_block_hash: string | null }>(`/blockchain/transactions?limit=${limit}`),
  listApiKeys: () => req<ApiKey[]>("/api-keys"),
  createApiKey: (name: string, scopes: string[]) =>
    req<ApiKey & { api_key: string }>("/api-keys", { method: "POST", body: JSON.stringify({ name, scopes }) }),
  revokeApiKey: (id: string) => req<{ ok: boolean }>(`/api-keys/${id}`, { method: "DELETE" }),
};

export const API_ROOT = API_URL.replace(/\/api\/v1$/, "");

async function reqRoot<T>(path: string): Promise<T> {
  const res = await fetch(`${API_ROOT}${path}`);
  if (!res.ok) throw new ApiError(res.status, res.statusText);
  return res.json() as Promise<T>;
}

export function shortAddr(addr: string): string {
  if (!addr) return "—";
  return addr.length > 13 ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr;
}

export function shortHash(hash: string): string {
  if (!hash) return "—";
  return hash.length > 16 ? `${hash.slice(0, 10)}…${hash.slice(-6)}` : hash;
}

/**
 * Parse API timestamps consistently.
 *
 * The backend currently returns some UTC datetimes without a timezone suffix,
 * for example "2026-12-03T16:05:52.597803". JavaScript interprets that format
 * as local time, which makes relative-time values incorrect in browsers outside
 * UTC. Treat timezone-naive API timestamps as UTC, while respecting timestamps
 * that already include Z or an explicit UTC offset.
 */
function parseUtcTimestamp(iso: string): Date {
  const hasExplicitTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso);
  return new Date(hasExplicitTimezone ? iso : `${iso}Z`);
}

/**
 * Deterministic date/time formatting for rendering.
 *
 * Pinning an explicit locale AND timezone makes the output identical
 * everywhere and avoids server/client hydration mismatches. All rendered
 * timestamps are displayed in UTC.
 */
export function formatDateTime(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === "") return "—";

  const d = parseUtcTimestamp(iso);
  if (Number.isNaN(d.getTime())) return "—";

  return d.toLocaleString("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }) + " UTC";
}

/**
 * Validate that an unknown value is a complete Agent before the UI renders
 * it as one. This is the guard that would have caught the verify-ownership
 * bug: the backend used to answer a successful verification with
 * {verified, agent_id, verified_at}, which is not an Agent — rendering it
 * crashed on agent.owners.map(...). Returns the agent when every field the
 * UI reads is present and correctly typed, otherwise null.
 */
export function toAgentOrNull(data: unknown): Agent | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;
  if (!isStr(d.id) || !isStr(d.name) || typeof d.description !== "string") return null;
  if (!isStr(d.owner_wallet) || !isStr(d.agent_wallet) || !isStr(d.category)) return null;
  if (!isStr(d.status) || !isStr(d.risk_level) || !isStr(d.created_at)) return null;
  if (typeof d.reputation_score !== "number" || !Number.isFinite(d.reputation_score)) return null;
  if (typeof d.approval_threshold !== "number" || !Number.isFinite(d.approval_threshold)) return null;
  if (!Array.isArray(d.owners) || !d.owners.every((o) => typeof o === "string")) return null;
  if (d.verified_at !== undefined && d.verified_at !== null && typeof d.verified_at !== "string") return null;
  if (d.public_key !== undefined && d.public_key !== null && typeof d.public_key !== "string") return null;
  return data as Agent;
}

/** Deterministic number formatting (grouping separators also vary by locale). */
export function formatNumber(n: number): string {
  return n.toLocaleString("en-US");
}

/**
 * Relative time ("5m ago"). Depends on Date.now(), so it is only stable
 * after hydration: use the <RelativeTime> component, which renders the
 * deterministic formatDateTime() on the server / first render and switches
 * to timeAgo() in an effect. Never call timeAgo() directly during render.
 */
export function timeAgo(iso: string): string {
  const d = parseUtcTimestamp(iso).getTime();
  if (Number.isNaN(d)) return iso;
  const s = Math.floor((Date.now() - d) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}