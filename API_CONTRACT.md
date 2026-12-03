# AgentProof — Shared API / Data Contract (FROZEN for all subagents)
Base: http://localhost:8000  Prefix: /api/v1  Auth: Bearer JWT (EIP-191 wallet verify) OR X-API-Key for /activities ingest.
DB: SQLite file backend/agentproof.db (SQLAlchemy, DATABASE_URL override to Postgres). No private keys stored. Ever.

## Meta Earth — VERIFIED LIVE 2026-12-02
- Chain: mechain_400-1, token MEC (1 MEC=1e6 umec), block ~3s
- Tendermint RPC: https://beta-hub-26657.explorer-testnet.me/status  (verified height 5639274, 2026-12-02T21:39:09Z, catching_up=false, app me-hub v2.0.18)
- REST: https://beta-hub-1317.explorer-testnet.me  (/cosmos/base/tendermint/v1beta1/blocks/latest, /node_info)
- Explorer: https://www.explorer-testnet.me  Faucet: https://www.mec.me/en-US/faucet
- Docs: https://docs.mec.me/docs/getting-started-for-developers/network-details/
- Architecture: Cosmos SDK Hub (Tendermint) + Rollup execution (WASM/EVM-compatible JSON-RPC per docs) + Celestia-based DA. So: Solidity contracts target the EVM-compatible Rollup JSON-RPC; Cosmos Hub anchoring is via REST checkpoint (latest block hash/height) + SHA-256 hash-chain. NEVER invent a tx hash. Anchor status: `pending` | `checkpointed` | `broadcast` (only with real tx hash from ME) | `failed`.
- HARBOR: Nov 16 2026-Jan 15 2027, submission Dec 21 2026 15:59 UTC, $100k USDT, track: AI & Trust Infrastructure. Registration deadline Nov 27 2026 has passed — note in docs, do not claim registered.

## Entities (snake_case JSON)
User{wallet_address, display_name, role: owner|admin|viewer, created_at}
Agent{id uuid, name, description, owner_wallet, agent_wallet, public_key, category, status: active|suspended|revoked|pending, reputation_score 0-100, risk_level: low|medium|high|critical, approval_threshold int>=1, owners[] wallets, metadata{}, created_at, verified_at}
Activity{id, agent_id, action_type, description, payload_hash sha256 hex, prev_hash, record_hash sha256(prev+payload+ts), severity: info|warning|critical, requires_approval bool, status: logged|pending_approval|approved|rejected|anchored, created_at}
Anchor{id, activity_id, record_hash, me_block_height int|null, me_block_hash str|null, tx_hash str|null, status, created_at} — tx_hash ONLY if real.
Approval{id, agent_id, activity_id|null, title, description, requested_by, threshold, status: pending|approved|rejected|expired, votes[] {voter, decision approve|reject, signature, created_at}}
Reputation{agent_id, score, verified_actions, flagged_actions, approvals_granted, approvals_denied, last_computed}
RiskAlert{id, agent_id, level, rule, message, created_at, acknowledged bool}
ApiKey{id, name, key_prefix, owner_wallet, scopes[], created_at, last_used_at} — only hash stored, full key shown once.
AuditLog{id, actor_wallet, action, resource, details{}, created_at}

## Endpoints (all return JSON; errors {detail})
GET  /health  -> {status, version, db, metaearth:{reachable, chain_id, latest_block_height}}
GET  /api/v1/metaearth/status -> live chain: chain_id, latest_block_height, latest_block_hash, latest_block_time, catching_up, node_moniker, app_version, rpc_url, rest_url, explorer_url
GET  /api/v1/metaearth/block/{height} -> proxied live block (or 502 if ME down, never fake)
POST /api/v1/auth/nonce {wallet_address} -> {nonce, message}
POST /api/v1/auth/verify {wallet_address, message, signature} -> {access_token, token_type:bearer} (EIP-191 eth_account)
GET  /api/v1/auth/me (Bearer)
POST /api/v1/agents (Bearer) {name, description, agent_wallet, public_key?, category, approval_threshold=1, owners=[]}
GET  /api/v1/agents?status=&search=&limit=50
GET  /api/v1/agents/{id}  PATCH /api/v1/agents/{id} (owner only)
POST /api/v1/agents/{id}/verify-ownership {message, signature} -> verifies agent_wallet signed challenge, sets verified_at, returns the FULL updated Agent (never a partial {verified, agent_id, verified_at} dict — the frontend renders the response as an agent)
POST /api/v1/agents/{id}/activities (Bearer or X-API-Key) {action_type, description, severity, requires_approval, payload{}} -> computes payload_hash/record_hash chain, runs risk rules, creates approval if requires_approval or severity=critical, returns activity
GET  /api/v1/agents/{id}/activities  GET /api/v1/activities?agent_id=&severity=&limit=
POST /api/v1/activities/{id}/anchor (Bearer) -> fetch live ME latest block, store checkpoint, status=checkpointed, return anchor (tx_hash=null, honest)
GET  /api/v1/activities/{id}/verify -> recompute hash chain, {valid, record_hash, payload_hash}
GET  /api/v1/agents/{id}/reputation  POST /api/v1/agents/{id}/reputation/recompute
GET  /api/v1/approvals?status=  POST /api/v1/approvals {agent_id, activity_id?, title, description, threshold?}
POST /api/v1/approvals/{id}/vote {decision, signature?} (Bearer, must be in agent owners)
GET  /api/v1/risk/alerts?agent_id=  POST /api/v1/risk/alerts/{id}/acknowledge
GET  /api/v1/analytics/overview -> {total_agents, active_agents, total_activities, anchored_count, pending_approvals, critical_alerts, avg_reputation, activities_by_day[7], risk_breakdown{}}
GET  /api/v1/verify/{agent_id} (public, no auth) -> agent public profile + reputation + recent anchored activities
GET  /api/v1/blockchain/transactions?limit= -> anchors list (real only) + live ME block checkpoint
POST /api/v1/api-keys (Bearer) {name, scopes[]} -> {api_key (once), ...}  GET /api/v1/api-keys  DELETE /api/v1/api-keys/{id}
GET  /api/v1/docs (FastAPI swagger at /docs)

## Reputation formula (deterministic, document it)
start 50; +1 per verified action (cap +20); +2 per granted approval; -5 per flagged/critical; -10 per rejected approval; -15 if suspended; clamp 0-100. Recompute on activity/approval events.
## Risk rules
- severity=critical -> critical alert + requires approval
- >10 activities in 60s from one agent -> high alert "burst"
- action_type in {transfer_funds, delete_data, external_payment, grant_access} without approval -> high alert
- failed signature verify -> critical alert
- reputation <30 -> high alert
