# AgentProof Dashboard Guide

Everything below is done in the dashboard — no terminal or curl needed.

1. **Connect wallet / sign in** — overview page, EIP-191 signature login.
2. **Register agent** — Agents → form (name, agent wallet, category,
   approval threshold, owners). Verify ownership on the agent page
   (agent wallet signs the challenge).
3. **Create activity** — Activity → Create activity (agent, action type,
   description, severity, approval flag, optional JSON payload). It
   appears immediately, hash-chained to the previous record.
4. **Approvals** — Approvals → Request approval; owners vote with wallet
   signatures; duplicate votes are rejected; threshold enforced server-side.
5. **Hub checkpoint** — agent page → Anchor (Hub checkpoint). Labelled
   "checkpointed, not broadcast"; never shown as an EVM transaction.
6. **EVM anchoring** — agent page → Anchor on Meta Earth EVM. Until
   contracts are deployed (authorized deployment only) the backend
   returns a clear not-configured error. After deployment, real tx hash,
   block, contract, record/prev hashes display and persist across refresh.
7. **Blockchain page** — Hub health (mechain_400-1) and EVM status
   (chain ID 400, deployment status, contract, service wallet + balance,
   EVM transaction history) shown separately.
8. **Reputation / Risk** — leaderboard, recompute, alerts + acknowledge.
9. **API keys** — Settings → create (shown once), list, revoke.
10. **Agent lifecycle** — agent page: suspend/reactivate, approval
    threshold edit, owners, reputation, risk, activity history.

## Deployment authorization (still required)
Contracts are NOT deployed. Deployment needs funded deployer + separate
service wallets and explicit user authorization; see
`contracts/DEPLOYMENT.md` and `docs/PHASE6_READINESS.md`. No transaction
hash or contract address exists until that completes and is verified.
