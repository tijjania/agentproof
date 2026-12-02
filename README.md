# AgentProof — Decentralized Trust & Accountability for Autonomous AI Agents

**Meta Earth HARBOR Hackathon 2026 · Track: AI & Trust Infrastructure**

AgentProof lets developers, businesses and individuals register AI agents, prove
who owns them, monitor what they do, score their reputation, require human
multi-owner approval for sensitive actions, and anchor tamper-evident activity
records against the Meta Earth testnet.

> **Honest status (2026-12-02).** The full MVP runs end-to-end locally and
> against the **live** Meta Earth testnet. Contracts are compiled and tested
> locally (19/19) but **not yet deployed on-chain** — no funded deployer wallet
> existed in this environment, and no deployment address or transaction hash is
> claimed anywhere in this repo. Anchors are therefore *checkpoints* against a
> real live block (height + hash fetched from Meta Earth), with `tx_hash: null`
> until a real broadcast happens. See `contracts/META_EARTH_INTEGRATION.md`.

## Live Meta Earth facts (verified 2026-12-02, not copied from memory)

| Item | Value |
|---|---|
| Chain | `mechain_400-1` (Cosmos SDK / Tendermint Hub) |
| Token | MEC (1 MEC = 10⁶ umec) |
| Block time | ~3 s |
| Tendermint RPC | https://beta-hub-26657.explorer-testnet.me |
| REST API | https://beta-hub-1317.explorer-testnet.me |
| Explorer | https://www.explorer-testnet.me |
| Faucet | https://www.mec.me/en-US/faucet |
| Docs | https://docs.mec.me/docs/getting-started-for-developers/network-details/ |
| Observed height | 5,639,422 at seed time; 5,639,414 for the E2E anchor checkpoint |
| App | `me-hub v2.0.18`, node `node2`, `catching_up: false` |

Meta Earth is modular: Cosmos Hub (settlement, Tendermint) + Rollup execution
layer (WASM / EVM-compatible JSON-RPC per the official docs) + Celestia-based
data-availability layer. AgentProof's Solidity contracts target the
EVM-compatible Rollup; the backend checkpoints activity hashes against the
live Hub. The Hub Tendermint RPC is **not** an EVM endpoint — the deploy config
has no default RPC URL on purpose.

## What it does (all 12 required features)

1. **Agent registration & identity** — name, description, agent wallet, category, owners.
2. **Cryptographically verifiable ownership** — EIP-191 challenge/response (`/auth`, `/agents/{id}/verify-ownership`); on-chain `ecrecover` in `AgentRegistry`.
3. **Activity monitoring** — every agent action logged with severity and payload hash.
4. **Tamper-evident records** — SHA-256 hash chain (`record_hash = H(prev_hash ‖ payload_hash ‖ ts)`), verifiable via `/activities/{id}/verify`.
5. **On-chain anchoring** — anchor checkpoints a record against a live Meta Earth block; Solidity `ActivityAnchor` enforces the chain on-chain.
6. **Reputation scoring** — deterministic 0–100 formula (see `docs/ARCHITECTURE.md`).
7. **Risk classification** — low / medium / high / critical rules (burst, critical severity, sensitive action without approval, failed signature, low reputation).
8. **Multi-owner approvals** — per-agent threshold; votes only from listed owners; threshold auto-approves/rejects the linked activity.
9. **Human authorization** — sensitive / critical actions create a pending approval and stay blocked until the threshold is met.
10. **Analytics dashboard** — overview, 7-day activity, risk breakdown, averages.
11. **Public verification** — `/verify/{agent_id}` and `/verify/[id]` in the UI, no login required.
12. **Developer API & docs** — REST API + Swagger at `/docs` + in-app API Docs page with curl examples; API keys (`X-API-Key`, hashed, shown once).

## Repo layout

```
agentproof/
├── backend/    FastAPI + SQLAlchemy (SQLite file, DATABASE_URL → Postgres)
├── frontend/   Next.js 14 + TypeScript App Router (11 routes)
├── contracts/  Solidity + Hardhat (AgentRegistry, ActivityAnchor, Reputation)
├── docs/       ARCHITECTURE.md, TEST_REPORT.md, DEMO_SCRIPT.md, HACKATHON_SUMMARY.md
├── scripts/    run-all.sh
├── API_CONTRACT.md
└── PROGRESS_REPORT.md
```

## Quick start

```bash
# 1. Backend (port 8000)
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # set SECRET_KEY for production
python seed.py         # 3 demo agents, 25 activities, 2 pending approvals, 3 live checkpoints
uvicorn app.main:app --port 8000

# 2. Frontend (port 3000) — in a second terminal
cd frontend
npm install
cp .env.example .env   # NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
npm run dev            # http://localhost:3000

# or both at once (from repo root):
./scripts/run-all.sh
```

Open http://localhost:3000, click **Demo wallet**, then register an agent, log an
activity, anchor it (Blockchain page shows the live Meta Earth block), and
approve the pending Nexus transfer (threshold 2).

## Tests — all passing, verified 2026-12-02

| Suite | Result |
|---|---|
| Backend pytest (`backend/tests/test_api.py`) | **15 passed** |
| Hardhat (`contracts`, `npx hardhat test`) | **19 passed** |
| Frontend (`npm run build` + smoke curl) | build clean, `/`, `/agents`, `/activity`, `/blockchain`, `/api-docs` → 200 |
| End-to-end (wallet nonce → sign → agent → activity → hash verify → anchor → reputation → public verify) | passed; anchor checkpointed at live block **5,639,414** |

Full detail: `docs/TEST_REPORT.md`.

## Security

- No passwords; wallet-signature auth only (EIP-191, expiring nonces, replay rejected).
- No private keys or seed phrases are ever stored, logged or requested.
- API keys stored as SHA-256 hashes, shown once at creation.
- Owner-only agent edits; approval votes only from listed owners.
- Pydantic validation on every input; audit log on every mutation.
- `SECRET_KEY` defaults to a dev-only value — set a real one in production.

## Hackathon

- Event: MetaEarth Hackathon 2026: HARBOR, Nov 16 2026 – Jan 15 2027, $100,000 USDT.
- Submission deadline: **Dec 21, 2026 15:59 UTC**. Registration closed Nov 27, 2026.
- Demo script (3–5 min): `docs/DEMO_SCRIPT.md`. Submission summary: `docs/HACKATHON_SUMMARY.md`.
