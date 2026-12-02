# AgentProof — Backend

FastAPI + SQLAlchemy backend for AgentProof, decentralized trust and
accountability infrastructure for autonomous AI agents, anchored to the
Meta Earth testnet (`mechain_400-1`).

## Stack

- Python 3.12, FastAPI, SQLAlchemy, Pydantic v2
- SQLite by default (`agentproof.db`); Postgres via `DATABASE_URL`
- `eth-account` for EIP-191 wallet signature verification, PyJWT for sessions
- `httpx` for live Meta Earth REST / Tendermint RPC calls

## Run

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # set a real SECRET_KEY in production
python seed.py         # optional demo data (idempotent)
uvicorn app.main:app --reload --port 8000
```

- API: http://localhost:8000
- Swagger docs: http://localhost:8000/docs
- Health: http://localhost:8000/health

## Auth

Wallet-only, no passwords. Flow:

1. `POST /api/v1/auth/nonce {wallet_address}` → `{nonce, message}`
2. Sign `message` with the wallet (EIP-191 personal_sign)
3. `POST /api/v1/auth/verify {wallet_address, message, signature}` → JWT
4. Send `Authorization: Bearer <token>`

Activity ingest also accepts `X-API-Key` (create one at `POST /api/v1/api-keys`).

## Meta Earth anchoring — honesty rule

Anchors are **checkpoints** against the live latest Meta Earth block
(height + hash fetched at anchor time). `tx_hash` is `null` unless a real
transaction was broadcast — this backend never invents a transaction hash.
If Meta Earth is unreachable, the anchor stays `pending` and the endpoint
returns 502 for live status/block reads.

Live endpoints (verified 2026-12-02):

- Tendermint RPC: https://beta-hub-26657.explorer-testnet.me/status
- REST: https://beta-hub-1317.explorer-testnet.me
- Chain: `mechain_400-1`, block time ~3s

## Reputation formula (deterministic)

Start 50; +1 per verified action (cap +20); +2 per granted approval;
−5 per flagged/critical action; −10 per rejected approval; −15 if
suspended; clamped to 0–100. Recomputed on activity/approval events.

## Tests

```bash
python -m pytest tests/ -v
```

Tests use a throwaway SQLite DB and mock Meta Earth calls, except one
live test that skips if the testnet is unreachable.
