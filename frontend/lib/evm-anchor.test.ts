// EVM anchoring UI state tests.
// Run: cd frontend && node --test lib/evm-anchor.test.ts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EVM_ANCHOR_LABELS,
  evmAnchorDescription,
  evmAnchorErrorMessage,
  evmAnchorState,
  isValidAddress,
  isValidTxHash,
  type EvmAnchor,
} from "./evm-anchor.ts";

const base: EvmAnchor = {
  id: "1",
  activity_id: "a1",
  agent_id: "agent1",
  agent_id_bytes32: "0x" + "11".repeat(32),
  record_hash: "ab".repeat(32),
  prev_hash: "00".repeat(32),
  chain_id: 400,
  contract_address: "0x" + "22".repeat(20),
  tx_hash: "0x" + "cd".repeat(32),
  block_number: 123,
  block_hash: "0x" + "ef".repeat(32),
  status: "confirmed",
  verified: true,
  created_at: "2026-12-15T00:00:00Z",
};

describe("evmAnchorState", () => {
  it("no record is Not Anchored", () => {
    assert.equal(evmAnchorState(null), "not_anchored");
    assert.equal(evmAnchorState(undefined), "not_anchored");
    assert.equal(EVM_ANCHOR_LABELS.not_anchored, "Not Anchored");
  });

  it("verified confirmed record with real tx is Confirmed", () => {
    assert.equal(evmAnchorState(base), "confirmed");
  });

  it("confirmed without tx hash is Verification Error, never success", () => {
    assert.equal(
      evmAnchorState({ ...base, tx_hash: null }),
      "verification_error"
    );
    assert.equal(
      evmAnchorState({ ...base, verified: false }),
      "verification_error"
    );
    assert.equal(
      evmAnchorState({ ...base, block_number: null }),
      "verification_error"
    );
    assert.equal(
      evmAnchorState({ ...base, contract_address: "0x0000000000000000000000000000000000000000" }),
      "verification_error"
    );
    assert.equal(
      evmAnchorState({ ...base, chain_id: 31337 }),
      "verification_error"
    );
  });

  it("prepared/pending/broadcast are Pending", () => {
    for (const status of ["prepared", "pending", "broadcast"]) {
      assert.equal(evmAnchorState({ ...base, status }), "pending");
    }
  });

  it("failed/reverted are Failed; unknown status is Verification Error", () => {
    assert.equal(evmAnchorState({ ...base, status: "failed" }), "failed");
    assert.equal(evmAnchorState({ ...base, status: "reverted" }), "failed");
    assert.equal(
      evmAnchorState({ ...base, status: "checkpointed" }),
      "verification_error"
    );
  });

  it("descriptions never call a Hub checkpoint an EVM anchor", () => {
    assert.match(evmAnchorDescription("not_anchored"), /not an EVM anchor/);
    assert.match(evmAnchorDescription("confirmed"), /RPC-based/);
  });
});

describe("hash/address validation", () => {
  it("validates tx hashes and addresses", () => {
    assert.equal(isValidTxHash("0x" + "ab".repeat(32)), true);
    assert.equal(isValidTxHash("ab".repeat(32)), false);
    assert.equal(isValidTxHash(null), false);
    assert.equal(isValidAddress("0x" + "22".repeat(20)), true);
    assert.equal(
      isValidAddress("0x0000000000000000000000000000000000000000"),
      false
    );
  });
});

describe("evmAnchorErrorMessage", () => {
  it("maps known backend errors to safe messages", () => {
    assert.match(
      evmAnchorErrorMessage(new Error("EVM anchoring is not configured")),
      /not configured/
    );
    assert.match(
      evmAnchorErrorMessage(new Error("requires an approved approval record")),
      /approved approval/
    );
    assert.match(
      evmAnchorErrorMessage(new Error("EVM RPC request failed: ReadTimeout")),
      /RPC service is unavailable/
    );
  });

  it("never leaks raw internals", () => {
    const msg = evmAnchorErrorMessage(
      new Error("Traceback http://118.175.0.249:8545/secret-key boom")
    );
    assert.doesNotMatch(msg, /secret-key|Traceback|118\.175/);
  });
});
