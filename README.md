# AgentProof — Decentralized Trust & Accountability for Autonomous AI Agents

**Meta Earth HARBOR Hackathon 2026 · Track: AI & Trust Infrastructure**

AgentProof lets developers, businesses and individuals register AI agents, prove
who owns them, monitor what they do, score their reputation, require human
multi-owner approval for sensitive actions, and anchor tamper-evident activity
records against the Meta Earth testnet.

> **Honest status (2026-12-15).** The MVP runs end-to-end locally and
> against the **live** Meta Earth Hub testnet. Contracts compile and
> **56 Hardhat tests pass**; backend **94 tests pass, 1 skipped**;
> frontend **19 tests pass** with clean type-check, lint, and build.
> Contracts are **not yet deployed on Meta Earth EVM Testnet** — deployment
> preparation, verification hardening, and CI are merged, but deployment
> itself awaits funded wallets and explicit authorization. No deployment
> address or transaction hash is claimed anywhere in this repo. Hub anchors
> are *checkpoints* against a real live block (`tx_hash: null`); EVM
> anchoring is implemented and tested locally and activates only after a
> real deployment. See `contracts/DEPLOYMENT.md` (runbook),
> `docs/PHASE6_READINESS.md` (readiness/blockers), and
> `docs/SUBMISSION_CHECKLIST.md`.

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
live Hub. The Hub Tendermint RPC is **not** an EVM endpoint — the EVM deploy config
(`ME_EVM_RPC_URL`, chain ID 400) is kept strictly separate from Hub config.

## What it does (all 12 required features)

1. **Agent registration & identity** — name, description, agent wallet, category, owners.
2. **Cryptographically verifiable ownership** — EIP-191 challenge/response (`/auth`, `/agents/{id}/verify-ownership`); on-chain `ecrecover` in `AgentRegistry`.
3. **Activity monitoring** — every agent action logged with severity and payload hash.
4. **Tamper-evident records** — SHA-256 hash chain (`record_hash = H(prev_hash ‖ payload_hash ‖ ts)`), verifiable via `/activities/{id}/verify`.
5. **Anchoring** — Hub checkpoint against a live Meta Earth block today; EVM `ActivityAnchor` anchoring implemented/tested, pending authorized deployment (never conflated).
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
