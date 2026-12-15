# AgentProof — HARBOR Submission Checklist & Requirement Map

Deadline: **2026-12-21 15:59 UTC**. Status as of 2026-12-15.
Note: `docs/PHASE6_READINESS.md` arrives with the Phase 6 PR; merge
Phase 6 before or together with this document so references resolve.
Nothing in this document claims a deployment, transaction, user
count, partnership, or benchmark that has not been verified.

## Requirement map

| Requirement | Implemented feature | Evidence | Status |
|---|---|---|---|
| Team 2–5, all ME ID advanced certified, captain registers | — | Registration/team status unconfirmed | **Blocked — user action** |
| ≥1 core feature on ME Network with run records | Hub checkpointing against live `mechain_400-1` blocks; EVM anchoring prepared | Live block checkpoints; `docs/PHASE6_READINESS.md` | Partial — EVM run record pending deployment |
| 3–5 min demo video, English narration/subtitles | Demo video built (3:08, narrated, captioned) | `docs/DEMO_SCRIPT.md` | Built — approval as submission cut pending |
| Final repo commit named | main `32c8056` (PR #7 merged) + Phase 6–8 patches pending review | GitHub | Pending final merge |
| Technical quality (30) | Hash-chained activities, signed approvals, EVM recovery hardening, CI | 56 contract + 94 backend + 19 frontend tests | Done |
| ME application (25) | Hub live integration; EVM chain-400 deployment prep | `contracts/DEPLOYMENT.md` | Partial — deployment pending authorization/funding |
| Product value (20) | Registration, ownership, monitoring, reputation, approvals, public verify | Live frontend/backend | Done |
| Innovation (15) | Deterministic reputation, multi-owner governance, honest anchor states | README | Done |
| UX (10) | Responsive UI, explicit Not Anchored/Pending/Confirmed/Failed/Verification Error states | Phase 7 frontend | Done |

## Completed / locally tested / testnet-tested / pending

- **Completed & live:** agent registration, EIP-191 ownership,
  activity hash chain, reputation, risk rules, signed multi-owner
  approvals, public verification, Hub checkpointing against live
  Meta Earth blocks.
- **Locally tested:** EVM deployment scripts, three-contract
  verification, EVM anchoring/recovery/failure modes, frontend EVM
  states. Local Hardhat results are **not** Meta Earth evidence.
- **Testnet-tested:** Hub RPC/REST reads and checkpoints only.
- **Pending:** EVM contract deployment (funded deployer + service
  wallets, explicit authorization), first real EVM anchor tx,
  independent verification (second trusted RPC or official EVM
  explorer — none verified available), HARBOR registration/team/ME ID
  confirmation, final commit naming, demo cut approval.

## Demo journey (exact)

1. Warm the backend (free-tier cold start ~40s) before judging.
2. Overview → live Hub network card (height advancing).
3. Agents → register/open agent → Verify ownership (EIP-191 sign).
4. Log activity → Verify hash chain.
5. Hub checkpoint the activity — label it checkpoint, not EVM anchor.
6. Approvals → sign votes to threshold for a sensitive action.
7. Agent page EVM section → show Not Anchored state and honest
   "not configured until deployment" message (or, after authorized
   deployment, Confirmed with real tx hash).
8. Public verification page without login.
9. Close with readiness/blockers from `docs/PHASE6_READINESS.md`.

## Commands

```bash
cd contracts && npm ci && npx hardhat compile && npx hardhat test   # 56
cd backend && python -m pytest tests/ -q                            # 94 passed, 1 skipped
cd frontend && npm ci && npm test && npx tsc --noEmit && npm run lint && npm run build
```

## Remaining user actions

1. Confirm HARBOR registration, team (2–5), ME ID certification.
2. Approve demo video cut or request screen-recorded version.
3. Review/merge Phase 6–8 patches; name final commit.
4. Create + fund deployer and service wallets; authorize deployment.
5. After deployment: record addresses/tx hashes from
   `deployments/mechain.json`, configure Render EVM env, anchor one
   real activity, update this checklist with real evidence only.
