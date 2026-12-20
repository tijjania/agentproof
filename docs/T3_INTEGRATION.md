# AgentProof × Terminal 3 — Private Checks integration

AgentProof Private Checks lets a user prove eligibility (over 18, eligible
country, income band, KYC-status field marked complete) to a brand, community
or program **without exposing the underlying data**. The private profile lives
in a Terminal 3 TEE vault contract; an org-owned agent may only ask it yes/no
questions, and only after the data owner grants it the `check` function.

Built for the Terminal 3 Build+Scale Agent Micro Grant (deadline
24 Dec 2026 15:59 UTC; existing builds allowed with T3 SDK integration;
80% traction across unique DIDs + analytics proof, 20% visibility).

## Architecture

```
User (did:t3n) ──store──▶ TEE vault contract (t3/contract, Rust→WASM)
      │                        ▲ check (booleans only)
      └──grant check──▶ AgentProof agent (org-owned DID)
                             ▲ invoke() with agent API key, pii_did=user
Verifier ──proof link──▶ t3/ Node service ──▶ answers + AgentProof reputation
                              │
                              └── traction analytics (hashed DIDs) + T3
                                  activity log / signed usage report
```

- `t3/` is a plain Node service, deliberately separate from the Next.js
  frontend: the T3 SDK's WASM component can break under Next.js/Turbopack
  bundling (official Quickstart warning).
- `t3/src/profile.js` is the pure eligibility core (schema + rules), mirrored
  in `t3/contract/src/logic.rs` inside the enclave. Check results contain
  booleans only — never raw values, in responses, errors, or logs.
- `t3/src/t3-client.js` is the SDK layer, coded against
  `@terminal3/t3n-sdk` 5.49.0 (pinned exactly; the SDK ships breaking changes
  in minor versions, so upgrades are deliberate) and verified against the
  installed package's type definitions.
- Until credentials exist the service reports **NOT_CONFIGURED** (like
  AgentProof's EVM `NOT_DEPLOYED`) and makes no T3 calls. Nothing simulates
  a live connection, a user, or traction.

## Honest limits

- Profile fields are **self-attested**. `kyc_status: "complete"` means the
  user marked it complete — it is **not** verified KYC or government-ID
  verification, and must never be marketed as such.
- The Rust contract is source-only so far: not compiled (no cargo in the
  authoring VM, host WIT deps not vendored). See `t3/contract/README.md`.
- No live Terminal 3 call has been made yet — that requires the operator's
  claimed API key (below). Traction numbers read zero until real users
  onboard; demo/local events are reported separately and never counted.

## Setup sequence (operator)

1. **Claim the developer key** at https://www.terminal3.io/claim-page
   (shown once). Store it in your secret manager; export as `T3N_API_KEY`.
   Never paste it into chat, code, or a commit.
2. **Install + test:** `cd t3 && npm install && npm test`
3. **Org + agent:** `T3N_API_KEY=… node scripts/admin-setup.mjs`
   Creates/reuses the organisation, mints the Private Checks agent, funds it
   (agents pay for their own metered calls; balance starts at zero).
   The agent API key prints **once** — store as `AGENT_API_KEY` immediately.
4. **Contract:** build + register the vault per `t3/contract/README.md`;
   set `T3_CONTRACT_ID` / `T3_CONTRACT_VERSION`.
5. **Configure + run:** set every value in `t3/.env.example`, then
   `npm start`. `GET /api/status` must read `CONFIGURED`.
6. **User flow:** user stores a profile (owner session), grants the agent
   `check` (`node scripts/grant.mjs grant` with the user's own key, or the
   onboarding UI), shares a proof link; verifiers `POST /api/check`
   `{ did, rules }` and receive booleans. Revoke any time
   (`scripts/grant.mjs revoke`).

## Environment variables

See `t3/.env.example` — placeholders only. Required for live checks:
`T3N_API_KEY`, `ORG_DID`, `AGENT_DID`, `AGENT_API_KEY`, `T3_CONTRACT_ID`,
`T3_CONTRACT_VERSION`; `T3_ENV` is `sandbox | testnet | production`
(default `testnet`). The status endpoint exposes missing variable **names**
only, never values.

## Traction proof method (grant's 80%)

- `GET /api/analytics` — unique DIDs (SHA-256 hashed before storage),
  checks/grants/revokes/profiles, checks per day. An event is recorded
  **only after** the corresponding real T3 call succeeds; local demo checks
  (`POST /api/demo/check`) are labelled and counted separately, never as users.
- Terminal 3's own records cross-check this: `fetchTractionProof()` in
  `t3/src/t3-client.js` pulls the org activity log (`getActivityLog`) and the
  signed org usage report (`createUsageReportClientFromSession`) — the
  credits-consumed-across-unique-DIDs evidence the judges score.
- No fake users, no Sybil DIDs, no simulated calls. If the number is zero,
  the dashboard says zero.

## API

| Route | Purpose |
|---|---|
| `GET /` | Public landing / onboarding page with live traction numbers |
| `GET /api/health`, `GET /api/status` | Integration state (CONFIGURED / NOT_CONFIGURED + missing names) |
| `GET /api/analytics` | Public traction numbers |
| `POST /api/check` `{did, rules}` | Yes/no answers via Terminal 3 invoke; 503 NOT_CONFIGURED until set up |
| `POST /api/demo/check` `{profile, rules}` | Local demo evaluation, labelled, never traction |
