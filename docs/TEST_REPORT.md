# AgentProof — Test Report

Verified end-to-end on 2026-12-02 by the principal agent (not only by the
subagents that wrote the code). All suites were re-run after the final
integration fix (Meta Earth timeout 5 s → 15 s, 2 → 3 attempts).

## Summary

| Suite | Command | Result |
|---|---|---|
| Backend API | `cd backend && .venv/bin/python -m pytest tests/ -q` | **15 passed, 0 failed** |
| Smart contracts | `cd contracts && npx hardhat test` | **19 passed, 0 failed** |
| Frontend build | `cd frontend && npm run build` | compiled successfully, type-check passed, 12 routes |
| Frontend smoke | `curl localhost:3000/` etc. | `/`, `/agents`, `/activity`, `/blockchain`, `/api-docs` → **200** |
| Live Meta Earth | `curl` Tendermint RPC + REST, and via backend `/api/v1/metaearth/status` | reachable, chain `mechain_400-1`, height 5,639,413–5,639,422 during testing |
| End-to-end | scripted wallet flow (see below) | **passed** |

## Backend tests (15)

`backend/tests/test_api.py` covers: health; mocked + **live** Meta Earth
status; auth nonce/verify round-trip with a real `eth-account` key, replay
rejection, bad-signature rejection; agent create/list/PATCH owner-only;
activity hash-chain + verify; honest anchor checkpoint; approval vote reaching
threshold auto-approving the linked activity; reputation recompute;
critical-alert-on-critical; public verify; API-key ingest including bad-key 401;
analytics overview.

## Contract tests (19)

- `ActivityAnchor` (7): first anchor, wrong-prev revert, duplicate revert,
  only-anchorer, batch anchor, batch validation, `verifyChain`.
- `AgentRegistry` (7): register + event, duplicate revert, admin-only,
  EIP-191 verify, non-owner signer reject, suspend/reactivate, multi-owner
  threshold.
- `Reputation` (5): update + event, >100 revert, clamp, only-oracle,
  oracle rotation.

## End-to-end script (live, 2026-12-02)

A fresh ephemeral wallet (created in the script, never stored) did:

1. `POST /auth/nonce` → 200, signed the message with `eth-account`.
2. `POST /auth/verify` → 200, JWT returned.
3. `POST /agents` → **201** ("E2E Probe Agent").
4. `POST /agents/{id}/activities` → **201**, status `logged`.
5. `GET /activities/{id}/verify` → **200, `valid: true`, `chain_link_valid: true`**.
6. `POST /activities/{id}/anchor` → **200, `status: checkpointed`,
   `me_block_height: 5639414`, `tx_hash: null`** (honest — no broadcast).
7. `GET /agents/{id}/reputation` → **200, score 51.0** (50 + 1 verified action).
8. `GET /verify/{id}` → **200**, public profile returned.
9. `GET /blockchain/transactions` → **200**, anchors listed + live checkpoint
   height 5,639,416.

The probe agents were then removed by resetting the DB (`rm agentproof.db`
+ `python seed.py`), restoring the clean demo state: 3 agents, 25 activities,
2 pending approvals, 1 critical alert, 3 anchors checkpointed at live block
5,639,422.

## Issues found during integration (and fixed)

1. **Anchor returned `pending` on first E2E attempt.** Cause: the sandbox
   egress proxy stalls Meta Earth calls; the 5 s timeout + 2 attempts were too
   tight. Fix: timeout 15 s, 3 attempts (`backend/app/config.py`,
   `backend/app/metaearth.py`). Re-run checkpointed immediately at 5,639,414.
   The failure mode itself was correct — `pending`, never a fabricated height.
2. **Contracts config defaulted the deploy RPC to the Hub Tendermint URL**
   and invented chain ID 400. Fix: no default RPC, no invented chain ID;
   `deploy.js` exits `NOT_DEPLOYED` and writes nothing. Re-verified:
   19 tests pass, deploy refuses cleanly.
3. **Frontend expected `Approval.created_at`.** Checked: the backend does
   return `created_at` on approvals. No change needed.

## Not yet tested / known limits

- **No on-chain deployment test** — contracts are tested on Hardhat's local
  network only. A funded Meta Earth testnet wallet + the Rollup EVM JSON-RPC
  URL are required; see `contracts/META_EARTH_INTEGRATION.md`.
- Meta Earth calls through this VM's egress proxy are occasionally slow;
  the backend degrades to 502 / `pending` and never fakes data.
- Frontend live-API behaviour was exercised via the backend smoke tests and
  curl; the browser UI was verified by HTTP 200 + rendered markup, not by a
  scripted browser click-through.
- Seed data uses placeholder owner wallets (`0x1111…`, `0x2222…`) for demo
  agents; real agents use real wallets via the register flow.
