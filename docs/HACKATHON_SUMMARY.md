# AgentProof — HARBOR Hackathon Submission Summary

- **Project:** AgentProof — decentralized trust & accountability infrastructure for autonomous AI agents.
- **Hackathon:** MetaEarth Hackathon 2026: HARBOR (Nov 16, 2026 – Jan 15, 2027).
- **Track:** AI & Trust Infrastructure (verifiable identity, AI agents, data authorization).
- **Prize pool:** 100,000 USDT total. Submission deadline: **Dec 21, 2026, 15:59 UTC**.
- **Repo:** this directory (`agentproof/`) — GitHub-ready (see `.gitignore`; no secrets, no `node_modules`, no `.venv`, no built artefacts committed).

## Problem

Autonomous agents act on their own — trading, messaging, deleting, spending.
There is no shared, verifiable record of who owns an agent, what it did, or
whether a human approved a sensitive action. That blocks businesses from
trusting agents with real responsibilities.

## Solution

AgentProof registers agents with wallet-verified identity, logs every action
in a SHA-256 hash chain, scores reputation deterministically, classifies risk,
blocks sensitive actions behind multi-owner human approval, and anchors
records against the live Meta Earth testnet. Anyone can publicly verify an
agent without logging in, and developers can integrate via a documented REST
API with API keys.

## What actually runs on ME Network

At least one core feature genuinely runs on ME Network, as the rules require:
every anchor is checkpointed against a **live** Meta Earth block fetched from
the official Tendermint RPC / Cosmos REST endpoints (chain `mechain_400-1`),
and the Blockchain page shows the live network health (height, hash, node,
app version). The Solidity contracts (`AgentRegistry`, `ActivityAnchor`,
`Reputation`) are written, compiled and fully tested locally; they are **not
yet deployed** to the testnet — no funded deployer wallet was available, and
this submission claims no deployment address or transaction hash. The deploy
script is ready and refuses to fabricate one.

## Tech stack

Next.js 16 + TypeScript · Python FastAPI + SQLAlchemy (SQLite / Postgres) ·
Solidity 0.8.20 + Hardhat · ethers v6 · Meta Earth testnet (`mechain_400-1`).

## Test evidence

Contracts 56 Hardhat tests passing (CI on PRs to main) · Backend 94
pytest passing, 1 skipped (gated local-Hardhat integration) · Frontend
19 tests passing, TypeScript/lint/production build clean · Hub anchor
checkpointed at live block 5,639,414 during initial E2E. EVM anchoring
is implemented and failure-tested but **not deployed**; see
`docs/PHASE6_READINESS.md` and `docs/SUBMISSION_CHECKLIST.md`.

## Team roles (as built)

Principal Architect, Frontend, Backend, Blockchain, AI Integration (reputation
/ risk rules), Security (EIP-191 auth, RBAC, audit log), Database, QA/Testing,
DevOps (run scripts, deployment docs) — executed as one autonomous team.

## How to run (judges)

```bash
./scripts/run-all.sh   # backend :8000, frontend :3000, seeded demo data
```

Then follow `docs/DEMO_SCRIPT.md` (3–5 min).
