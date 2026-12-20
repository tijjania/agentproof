import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Analytics } from "../src/analytics.js";
import { loadConfig, NotConfiguredError } from "../src/config.js";
import { createApp } from "../src/server.js";

const DID = "did:t3n:" + "c".repeat(40);
let server, base, analytics;

before(async () => {
  analytics = new Analytics();
  // No credentials in env => honest NOT_CONFIGURED, and the check function
  // throws exactly what the real T3 layer throws in that state.
  const config = loadConfig({});
  server = createApp({
    config,
    analytics,
    checkFn: async () => {
      throw new NotConfiguredError(config.status.missing);
    },
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test("status reports NOT_CONFIGURED with missing names, no values", async () => {
  const res = await fetch(`${base}/api/status`);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.t3.state, "NOT_CONFIGURED");
  assert.ok(body.t3.missing.includes("T3N_API_KEY"));
  assert.ok(body.t3.missing.includes("AGENT_API_KEY"));
});

test("landing page serves and carries the self-attested disclaimer", async () => {
  const res = await fetch(`${base}/`);
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /Private Checks/);
  assert.match(html, /self-attested/);
  assert.match(html, /not verified KYC/);
});

test("check without credentials is 503 NOT_CONFIGURED and records no traction", async () => {
  const res = await fetch(`${base}/api/check`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ did: DID, rules: { min_age: 18 } }),
  });
  const body = await res.json();
  assert.equal(res.status, 503);
  assert.equal(body.error, "NOT_CONFIGURED");
  assert.equal(analytics.summary().checks_run, 0);
  assert.equal(analytics.summary().unique_dids, 0);
});

test("check rejects a malformed DID before any upstream call", async () => {
  const res = await fetch(`${base}/api/check`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ did: "not-a-did", rules: { min_age: 18 } }),
  });
  assert.equal(res.status, 400);
});

test("demo check is labelled local and never counted as traction", async () => {
  const res = await fetch(`${base}/api/demo/check`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      profile: { country: "NG", date_of_birth: "2000-01-01" },
      rules: { min_age: 18, country_in: ["NG"] },
    }),
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.source, "local_demo");
  assert.deepEqual(body.answers, { min_age: true, country_in: true });
  const s = analytics.summary();
  assert.equal(s.checks_run, 0);
  assert.equal(s.unique_dids, 0);
  assert.equal(s.local_demo_events, 1);
});

test("analytics endpoint reports honest zeros", async () => {
  const res = await fetch(`${base}/api/analytics`);
  const body = await res.json();
  assert.equal(body.traction.unique_dids, 0);
  assert.equal(body.traction.checks_run, 0);
});

test("a successful T3-backed check records exactly one traction event", async () => {
  const store = new Analytics();
  const config = loadConfig({
    T3N_API_KEY: "test-only",
    ORG_DID: DID,
    AGENT_DID: DID,
    AGENT_API_KEY: "test-only",
    T3_CONTRACT_ID: "z:test:private-checks/contracts",
    T3_CONTRACT_VERSION: "0.1.0",
  });
  assert.equal(config.status.state, "CONFIGURED");
  const app = createApp({
    config,
    analytics: store,
    // Stand-in for the T3 invoke, injected only in this test. Production
    // code always calls the real SDK; nothing here simulates traction in
    // the shipped service.
    checkFn: async () => ({ answers: { min_age: true }, self_attested: true }),
  });
  await new Promise((r) => app.listen(0, r));
  try {
    const res = await fetch(`http://127.0.0.1:${app.address().port}/api/check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ did: DID, rules: { min_age: 18 } }),
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.source, "terminal3");
    assert.equal(store.summary().checks_run, 1);
    assert.equal(store.summary().unique_dids, 1);
  } finally {
    app.close();
  }
});
