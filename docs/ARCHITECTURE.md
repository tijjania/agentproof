# AgentProof — Architecture

## System diagram (text)

```
User / wallet (MetaMask or demo wallet, EIP-191)
        │  HTTPS / JSON
        ▼
Next.js 14 frontend (port 3000) ── fetch ──► FastAPI backend (port 8000)
  11 routes, typed api.ts client              │  SQLAlchemy
  demo fallback when backend offline          ▼
                                        SQLite agentproof.db
                                        (DATABASE_URL → Postgres)
        │                                          │
        │  live reads (5–15s timeout, retries)     │  hash chain + anchors
        ▼                                          ▼
Meta Earth testnet                        Solidity contracts (Hardhat)
  Tendermint RPC /status                   AgentRegistry / ActivityAnchor /
  Cosmos REST /blocks/latest               Reputation  (EVM Rollup target,
  chain mechain_400-1                      NOT YET DEPLOYED — see below)
```

## Backend — FastAPI (`backend/app/`)

- `main.py` — CORS (localhost:3000), `/health`, `/docs`, routers under `/api/v1`.
- `models.py` — 10 entities: User, Agent, Activity, Anchor, Approval,
  ApprovalVote, ReputationScore, RiskAlert, ApiKey, AuditLog.
- `security.py` — JWT (HS256), expiring in-memory nonces, EIP-191 verification
  via `eth-account`, SHA-256 API keys (`ap_` + 8-char prefix).
- `metaearth.py` — live client only. Fetches Tendermint `/status` and Cosmos
  REST blocks; 10 s status cache; 3 attempts; on failure raises
  `MetaEarthUnavailable` and callers return 502. **Never fabricates** heights,
  hashes or tx hashes. (Sandbox note: the VM egress proxy needs an explicit
  IPv4-resolved proxy and `trust_env=False`; inert on a normal host.)
- `helpers.py` — SHA-256 hash chain + audit logging.
- `reputation.py` — deterministic formula, also mirrored in `Reputation.sol`.
- `risk.py` — the 5 rules in `API_CONTRACT.md`.

### Reputation formula

Start 50. +1 per verified action (cap +20). +2 per granted approval.
−5 per flagged / critical action. −10 per rejected approval. −15 if suspended.
Clamped to 0–100. Recomputed on activity and approval events.

### Risk rules

| Rule | Level |
|---|---|
| `severity = critical` | critical + approval required |
| >10 activities / 60 s from one agent | high ("burst") |
| `transfer_funds` / `delete_data` / `external_payment` / `grant_access` without approval | high |
| Failed signature verification | critical |
| Reputation < 30 | high |

### Hash chain

`payload_hash = SHA256(canonical JSON payload)`
`record_hash = SHA256(prev_hash ‖ payload_hash ‖ created_at)`
`GET /activities/{id}/verify` recomputes both and checks the neighbour links.

### Anchoring — honest model

1. Activity is logged and hash-chained locally.
2. `POST /activities/{id}/anchor` fetches the **live** latest Meta Earth block.
3. An `Anchor` row is stored with `me_block_height`, `me_block_hash`,
   `status = checkpointed`, `tx_hash = null`.
4. `tx_hash` is set **only** when a real transaction is broadcast on Meta
   Earth (via the deployed `ActivityAnchor` contract). Until then the UI shows
   "— checkpointed, not broadcast". A `pending` anchor means the live fetch
   failed at that moment; retrying is safe and idempotent.

## Frontend — Next.js 14 (`frontend/`)

App Router + TypeScript, custom CSS (dark Web3 SaaS, responsive), `ethers` v6
only. `lib/api.ts` is a typed client for every contract endpoint;
`lib/demo.ts` is contract-shaped fallback data shown with a "Backend offline"
banner; `lib/wallet.ts` does MetaMask EIP-191 signing plus an ephemeral
in-memory demo wallet (never asks for a seed phrase).

Routes: `/` Overview, `/agents`, `/agents/[id]`, `/activity`, `/approvals`,
`/reputation`, `/risk`, `/blockchain`, `/verify/[id]`, `/settings`, `/api-docs`.

## Contracts — Solidity (`contracts/`)

- `AgentRegistry.sol` — register (admin, duplicate `agentId` reverts),
  EIP-191 ownership verify via `ecrecover`, suspend/reactivate/revoke,
  multi-owner set with threshold validation.
- `ActivityAnchor.sol` — `anchorActivity` enforces the hash chain
  (`prevHash` must equal the agent's last anchor), `batchAnchor`,
  `verifyChain`, anchorer-only with admin rotation.
- `Reputation.sol` — oracle-only score updates, clamp at 100, oracle rotation.

Compiled with Solidity 0.8.20, tested with Hardhat (19 tests).
Deployment: `scripts/deploy.js` writes `deployments/<network>.json` **only**
with real returned addresses; without `ME_RPC_URL` + funded `PRIVATE_KEY` it
exits `NOT_DEPLOYED` and writes nothing. The Rollup EVM JSON-RPC URL was not
among the verified official facts, so none is invented in config — set it from
https://docs.mec.me before deploying. Full procedure + faucet steps:
`contracts/META_EARTH_INTEGRATION.md`.

## Database schema

SQLite file `backend/agentproof.db` (created on first run / by `seed.py`).
All tables are SQLAlchemy models in `backend/app/models.py`; the same models
run on Postgres via `DATABASE_URL`. Key relations: Agent 1—N Activity,
Activity 1—1 Anchor, Agent 1—N Approval, Approval 1—N ApprovalVote,
Agent 1—1 ReputationScore, Agent 1—N RiskAlert.

## Deployment

- Dev: `./scripts/run-all.sh` (backend :8000, frontend :3000).
- Production: set `SECRET_KEY`, `DATABASE_URL` (Postgres), `ME_HTTP_TIMEOUT`;
  run uvicorn behind a reverse proxy, `npm run build && npm run start`;
  deploy contracts first, then set the contract addresses in backend config
  (currently anchors are Hub checkpoints; contract addresses are recorded in
  `contracts/deployments/` after a real deploy).
