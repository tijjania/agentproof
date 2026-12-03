// Demo fallback data — used only when the backend is unreachable.
// Shapes match API_CONTRACT.md exactly. Clearly labelled "demo data" in the UI.

import type {
  Activity,
  Agent,
  AnalyticsOverview,
  Anchor,
  Approval,
  MetaEarthStatus,
  Reputation,
  RiskAlert,
} from "./api";

// Demo data is generated lazily by the getDemo*() factories below, at the
// moment a page falls back to it (inside an effect, after hydration).
// Nothing here calls Date.now() at module scope: a module-scope timestamp
// is baked in when the server imports the module and again when the client
// bundle evaluates it, so server and client renders would disagree.
const iso = (now: number, minsAgo: number) => new Date(now - minsAgo * 60_000).toISOString();
const day = (now: number, n: number) => {
  const d = new Date(now - n * 86_400_000);
  return d.toISOString().slice(0, 10);
};

export function getDemoAgents(): Agent[] {
  const now = Date.now();
  return [
  {
    id: "demo-agent-1",
    name: "Atlas Trader",
    description: "Autonomous portfolio rebalancing agent for DeFi positions on Meta Earth.",
    owner_wallet: "0x8f2a1c9d4e5b6a7f8c9d0e1f2a3b4c5d6e7f8a9b",
    agent_wallet: "0x1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b",
    public_key: "0x04a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
    category: "trading",
    status: "active",
    reputation_score: 87,
    risk_level: "low",
    approval_threshold: 2,
    owners: ["0x8f2a1c9d4e5b6a7f8c9d0e1f2a3b4c5d6e7f8a9b", "0x3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d"],
    created_at: iso(now, 60 * 24 * 12),
    verified_at: iso(now, 60 * 24 * 11),
  },
  {
    id: "demo-agent-2",
    name: "Sentinel Moderator",
    description: "Community moderation agent that flags spam and escalates abuse reports.",
    owner_wallet: "0x5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f",
    agent_wallet: "0x2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c",
    public_key: null,
    category: "moderation",
    status: "active",
    reputation_score: 74,
    risk_level: "medium",
    approval_threshold: 1,
    owners: ["0x5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f"],
    created_at: iso(now, 60 * 24 * 8),
    verified_at: iso(now, 60 * 24 * 8),
  },
  {
    id: "demo-agent-3",
    name: "Vault Keeper",
    description: "Treasury operations agent. High-value transfers require multi-owner approval.",
    owner_wallet: "0x9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b",
    agent_wallet: "0x3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d",
    public_key: null,
    category: "treasury",
    status: "active",
    reputation_score: 41,
    risk_level: "high",
    approval_threshold: 3,
    owners: [
      "0x9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b",
      "0x8f2a1c9d4e5b6a7f8c9d0e1f2a3b4c5d6e7f8a9b",
      "0x5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f",
    ],
    created_at: iso(now, 60 * 24 * 5),
    verified_at: null,
  },
  {
    id: "demo-agent-4",
    name: "Scout Researcher",
    description: "On-chain research agent that summarises governance proposals.",
    owner_wallet: "0x1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d",
    agent_wallet: "0x4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e",
    public_key: null,
    category: "research",
    status: "pending",
    reputation_score: 50,
    risk_level: "low",
    approval_threshold: 1,
    owners: ["0x1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d"],
    created_at: iso(now, 90),
    verified_at: null,
  },
];
}

export function getDemoActivities(): Activity[] {
  const now = Date.now();
  return [
  { id: "demo-act-1", agent_id: "demo-agent-1", action_type: "rebalance_portfolio", description: "Rebalanced portfolio: moved 2.5% allocation from MEC staking to liquidity pool.", payload_hash: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2", prev_hash: "0000000000000000000000000000000000000000000000000000000000000000", record_hash: "f0e1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2", severity: "info", requires_approval: false, status: "anchored", created_at: iso(now, 35) },
  { id: "demo-act-2", agent_id: "demo-agent-3", action_type: "transfer_funds", description: "Requested transfer of 500 MEC to operations wallet — awaiting approval.", payload_hash: "b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3", prev_hash: "f0e1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2", record_hash: "e1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1", severity: "critical", requires_approval: true, status: "pending_approval", created_at: iso(now, 62) },
  { id: "demo-act-3", agent_id: "demo-agent-2", action_type: "flag_content", description: "Flagged 3 posts as spam in community channel #general.", payload_hash: "c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4", prev_hash: "e1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1", record_hash: "d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0", severity: "warning", requires_approval: false, status: "logged", created_at: iso(now, 140) },
  { id: "demo-act-4", agent_id: "demo-agent-1", action_type: "execute_trade", description: "Executed limit order: swapped 120 MEC for USDT at target price.", payload_hash: "d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5", prev_hash: "d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0", record_hash: "c3b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9", severity: "info", requires_approval: false, status: "anchored", created_at: iso(now, 300) },
  { id: "demo-act-5", agent_id: "demo-agent-3", action_type: "grant_access", description: "Attempted to grant treasury read access without approval — blocked by policy.", payload_hash: "e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6", prev_hash: "c3b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9", record_hash: "b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8", severity: "critical", requires_approval: true, status: "rejected", created_at: iso(now, 60 * 26) },
];
}

export function getDemoApprovals(): Approval[] {
  const now = Date.now();
  return [
  {
    id: "demo-appr-1",
    agent_id: "demo-agent-3",
    activity_id: "demo-act-2",
    title: "Transfer 500 MEC to operations wallet",
    description: "Vault Keeper requested a high-value transfer. Requires 2 of 3 owner approvals.",
    requested_by: "0x9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b",
    threshold: 2,
    status: "pending",
    created_at: iso(now, 62),
    votes: [{ voter: "0x9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b", decision: "approve", signature: "0xdeadbeef", created_at: iso(now, 50) }],
  },
  {
    id: "demo-appr-2",
    agent_id: "demo-agent-1",
    activity_id: null,
    title: "Raise daily trade limit to 1,000 MEC",
    description: "Atlas Trader requests a higher daily trade limit for the coming week.",
    requested_by: "0x8f2a1c9d4e5b6a7f8c9d0e1f2a3b4c5d6e7f8a9b",
    threshold: 2,
    status: "pending",
    created_at: iso(now, 120),
    votes: [],
  },
];
}

export function getDemoAlerts(): RiskAlert[] {
  const now = Date.now();
  return [
  { id: "demo-alert-1", agent_id: "demo-agent-3", level: "critical", rule: "sensitive_action_without_approval", message: "grant_access attempted without approval and was blocked by policy.", created_at: iso(now, 60 * 26), acknowledged: false },
  { id: "demo-alert-2", agent_id: "demo-agent-3", level: "high", rule: "reputation_below_threshold", message: "Reputation score 41 is approaching the high-risk threshold (< 30).", created_at: iso(now, 60 * 5), acknowledged: false },
  { id: "demo-alert-3", agent_id: "demo-agent-2", level: "medium", rule: "burst_activity", message: "12 moderation actions in 60 seconds — above the burst threshold of 10.", created_at: iso(now, 60 * 30), acknowledged: true },
];
}

export function getDemoAnchors(): Anchor[] {
  const now = Date.now();
  return [
  { id: "demo-anchor-1", activity_id: "demo-act-1", record_hash: "f0e1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2", me_block_height: 5639274, me_block_hash: "9F2A1B3C4D5E6F708192A3B4C5D6E7F8091A2B3C4D5E6F708192A3B4C5D6E7F", tx_hash: null, status: "checkpointed", created_at: iso(now, 35) },
  { id: "demo-anchor-2", activity_id: "demo-act-4", record_hash: "c3b4a5968778695a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9", me_block_height: 5639102, me_block_hash: "1A2B3C4D5E6F708192A3B4C5D6E7F8091A2B3C4D5E6F708192A3B4C5D6E7F80", tx_hash: null, status: "checkpointed", created_at: iso(now, 300) },
];
}

export function getDemoOverview(): AnalyticsOverview {
  const now = Date.now();
  return {
  total_agents: 4,
  active_agents: 3,
  total_activities: 128,
  anchored_count: 42,
  pending_approvals: 2,
  critical_alerts: 1,
  avg_reputation: 63,
  activities_by_day: [6, 7, 5, 8, 6, 9, 7].map((count, i) => ({ date: day(now, 6 - i), count })),
  risk_breakdown: { low: 2, medium: 1, high: 1, critical: 0 },
};
}

export function getDemoMetaEarth(): MetaEarthStatus {
  const now = Date.now();
  return {
  chain_id: "mechain_400-1",
  latest_block_height: 5639274,
  latest_block_hash: "9F2A1B3C4D5E6F708192A3B4C5D6E7F8091A2B3C4D5E6F708192A3B4C5D6E7F",
  latest_block_time: new Date(now - 3000).toISOString(),
  catching_up: false,
  node_moniker: "me-hub",
  app_version: "v2.0.18",
  rpc_url: "https://beta-hub-26657.explorer-testnet.me",
  rest_url: "https://beta-hub-1317.explorer-testnet.me",
  explorer_url: "https://www.explorer-testnet.me",
};
}

export function getDemoReputations(): Record<string, Reputation> {
  const now = Date.now();
  return {
  "demo-agent-1": { agent_id: "demo-agent-1", score: 87, verified_actions: 42, flagged_actions: 1, approvals_granted: 9, approvals_denied: 0, last_computed: iso(now, 35) },
  "demo-agent-2": { agent_id: "demo-agent-2", score: 74, verified_actions: 31, flagged_actions: 3, approvals_granted: 4, approvals_denied: 1, last_computed: iso(now, 140) },
  "demo-agent-3": { agent_id: "demo-agent-3", score: 41, verified_actions: 18, flagged_actions: 6, approvals_granted: 2, approvals_denied: 3, last_computed: iso(now, 62) },
  "demo-agent-4": { agent_id: "demo-agent-4", score: 50, verified_actions: 0, flagged_actions: 0, approvals_granted: 0, approvals_denied: 0, last_computed: iso(now, 90) },
};
}

export function demoAgentById(id: string): Agent | undefined {
  return getDemoAgents().find((a) => a.id === id);
}

export function getDemoReputation(id: string): Reputation | undefined {
  return getDemoReputations()[id];
}
