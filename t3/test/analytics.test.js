import { test } from "node:test";
import assert from "node:assert/strict";
import { Analytics, hashDid } from "../src/analytics.js";

const DID_A = "did:t3n:" + "a".repeat(40);
const DID_B = "did:t3n:" + "b".repeat(40);

test("hashDid hashes and validates shape", () => {
  assert.match(hashDid(DID_A), /^[0-9a-f]{64}$/);
  assert.equal(hashDid(DID_A), hashDid(DID_A.toUpperCase().replace("DID:T3N:", "did:t3n:")));
  assert.throws(() => hashDid("did:example:123"), /did:t3n/);
  assert.throws(() => hashDid(""), /did:t3n/);
});

test("traction counts unique hashed DIDs, checks, grants, revokes", () => {
  const a = new Analytics();
  const day = new Date("2026-12-20T10:00:00Z");
  a.recordTraction("profile_stored", DID_A, day);
  a.recordTraction("grant_created", DID_A, day);
  a.recordTraction("check_run", DID_A, day);
  a.recordTraction("check_run", DID_A, day);
  a.recordTraction("check_run", DID_B, day);
  a.recordTraction("grant_revoked", DID_A, day);
  const s = a.summary();
  assert.equal(s.unique_dids, 2);
  assert.equal(s.checks_run, 3);
  assert.equal(s.grants_created, 1);
  assert.equal(s.grants_revoked, 1);
  assert.equal(s.profiles_stored, 1);
  assert.deepEqual(s.checks_per_day, { "2026-12-20": 3 });
  // Raw DIDs are never stored.
  assert.ok(!JSON.stringify(a.events).includes(DID_A));
});

test("local demo events never count as users or traction", () => {
  const a = new Analytics();
  a.recordLocal("demo_check");
  a.recordLocal("demo_check");
  const s = a.summary();
  assert.equal(s.unique_dids, 0);
  assert.equal(s.checks_run, 0);
  assert.equal(s.local_demo_events, 2);
});

test("unknown traction event types are rejected", () => {
  const a = new Analytics();
  assert.throws(() => a.recordTraction("page_view", DID_A), /unknown traction event/);
});
