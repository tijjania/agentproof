// Frontend unit tests for the ownership-verification crash regression.
// Run: cd frontend && node --test lib/api.test.ts
// (Node >= 22 strips types; no test framework dependency.)
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildApprovalVoteMessage, formatDateTime, timeAgo, toAgentOrNull, type Agent } from "./api.ts";

const fullAgent: Agent = {
  id: "4cfec7b3-e3b5-428d-81fd-842e60127aff",
  name: "Repro Agent",
  description: "repro",
  owner_wallet: "0x53305b321f7e63fc84b681228f48ec3a2edfce7b",
  agent_wallet: "0x276caafc9d4dac6521c5f07adc1358db9392fe7e",
  public_key: null,
  category: "research",
  status: "pending",
  reputation_score: 50,
  risk_level: "low",
  approval_threshold: 1,
  owners: ["0x53305b321f7e63fc84b681228f48ec3a2edfce7b"],
  created_at: "2026-12-03T06:51:06Z",
  verified_at: null,
};

describe("toAgentOrNull (verify-ownership crash guard)", () => {
  it("accepts a complete agent", () => {
    assert.equal(toAgentOrNull(fullAgent), fullAgent);
    assert.equal(toAgentOrNull({ ...fullAgent, verified_at: "2026-12-03T06:56:45Z" })?.status, "pending");
  });

  it("rejects the old partial verify-ownership response", () => {
    // This is the exact shape the backend used to return on success.
    // Rendering it as an agent crashed the page on agent.owners.map(...).
    const oldShape = {
      verified: true,
      agent_id: "4cfec7b3-e3b5-428d-81fd-842e60127aff",
      verified_at: "2026-12-03T06:56:45Z",
    };
    assert.equal(toAgentOrNull(oldShape), null);
  });

  it("rejects agents missing owners or with a non-array owners", () => {
    const noOwners: Partial<Agent> = { ...fullAgent };
    delete noOwners.owners;
    assert.equal(toAgentOrNull(noOwners), null);
    assert.equal(toAgentOrNull({ ...fullAgent, owners: undefined }), null);
    assert.equal(toAgentOrNull({ ...fullAgent, owners: "0xabc" }), null);
    assert.equal(toAgentOrNull({ ...fullAgent, owners: ["0xabc", 42] }), null);
  });

  it("rejects non-objects and agents with wrong-typed fields", () => {
    assert.equal(toAgentOrNull(null), null);
    assert.equal(toAgentOrNull(undefined), null);
    assert.equal(toAgentOrNull("agent"), null);
    assert.equal(toAgentOrNull([fullAgent]), null);
    assert.equal(toAgentOrNull({ ...fullAgent, reputation_score: "50" }), null);
    assert.equal(toAgentOrNull({ ...fullAgent, reputation_score: Number.NaN }), null);
    assert.equal(toAgentOrNull({ ...fullAgent, name: "" }), null);
    assert.equal(toAgentOrNull({ ...fullAgent, verified_at: 123 }), null);
  });
});

describe("formatDateTime", () => {
  it("formats a valid ISO timestamp in UTC, deterministically", () => {
    const out = formatDateTime("2026-12-03T06:56:45Z");
    assert.match(out, /Dec 3, 2026/);
    assert.ok(out.endsWith("UTC"), out);
    assert.equal(formatDateTime("2026-12-03T06:56:45Z"), out);
  });

  it("never returns undefined for missing or malformed input", () => {
    assert.equal(formatDateTime(undefined), "—");
    assert.equal(formatDateTime(null), "—");
    assert.equal(formatDateTime(""), "—");
    assert.equal(formatDateTime("not-a-date"), "—");
  });
});
describe("UTC timestamp handling", () => {
  it("interprets timezone-less API timestamps as UTC", () => {
    const timestamp = "2026-12-03T16:05:52.597803";

    assert.equal(
      formatDateTime(timestamp),
      formatDateTime(`${timestamp}Z`)
    );
  });

  it("calculates relative time correctly for timezone-less timestamps", () => {
    const originalNow = Date.now;

    Date.now = () => Date.parse("2026-12-03T16:06:00.000Z");

    try {
      assert.equal(timeAgo("2026-12-03T16:05:52.597803"), "7s ago");
    } finally {
      Date.now = originalNow;
    }
  });
});

describe("approval vote message", () => {
  it("binds a decision to the approval, agent, wallet and network", () => {
    assert.equal(
      buildApprovalVoteMessage("approval-123", "agent-456", "approve", "0xAbC"),
      [
        "AgentProof approval vote",
        "Approval ID: approval-123",
        "Agent ID: agent-456",
        "Decision: approve",
        "Voter: 0xabc",
        "Network: mechain_400-1",
      ].join("\n"),
    );
  });

  it("changes when the decision changes", () => {
    assert.notEqual(
      buildApprovalVoteMessage("approval-123", "agent-456", "approve", "0xabc"),
      buildApprovalVoteMessage("approval-123", "agent-456", "reject", "0xabc"),
    );
  });
});
