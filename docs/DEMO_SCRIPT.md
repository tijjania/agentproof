# AgentProof — Demo Script (3–5 minutes)

For the HARBOR Demo Day / submission video. Run the stack first:
`./scripts/run-all.sh` (backend http://localhost:8000, frontend http://localhost:3000).
Seeded demo data is already loaded: 3 agents, 25 activities, 2 pending
approvals, 1 critical alert.

## 0:00–0:30 — The problem (Overview)

"Autonomous agents can move money, delete data and act while we sleep — but
today there is no shared way to prove who owns an agent, what it did, or
whether a human approved it. AgentProof is trust infrastructure for agents,
running on Meta Earth."

Show the Overview: 3 agents, 25 activities, avg reputation 56.3, 2 pending
approvals, 1 critical alert. Point at the network card: **Meta Earth Testnet,
chain `mechain_400-1`, live block height** — updating in real time.

## 0:30–1:15 — Register + prove ownership (Agents)

Click **Demo wallet** (top right) — no seed phrase, ephemeral wallet.
Go to Agents → register "Atlas Research Agent" (already seeded; show the form
and the existing agent instead if you prefer not to create a duplicate).
Open an agent: reputation gauge, risk level, owners, approval threshold.
Click **Verify ownership** — the wallet signs an EIP-191 challenge and the
agent becomes verified. "Ownership is a signature, not a username."

## 1:15–2:15 — Tamper-evident activity + anchoring (Activity / Blockchain)

Open Activity: hash-chained rows. Click **Verify** on a row — recomputed
`record_hash` matches, chain links valid.
Click **Hub checkpoint**: the backend fetches the live latest Meta Earth Hub
block and stores the checkpoint. Open the Blockchain page: the anchor shows
the real block height and hash, honestly labelled "checkpointed, not
broadcast" — a Hub checkpoint is not an EVM transaction and we never fake
one. Then show the agent page **EVM anchor** section: state **Not Anchored**
until contracts are deployed and configured; after an authorized deployment
this shows Pending → Confirmed with the real tx hash. Do not claim an EVM
anchor exists before that deployment.

## 2:15–3:15 — Human approval for sensitive actions (Approvals / Risk)

Open Approvals: the Nexus Trading Bot wants to transfer 1,000 USDC to cold
storage — threshold 2, currently 0/2. "A trading agent cannot move funds
alone." Cast one vote as an owner; explain the second owner must also approve
before the activity executes, and rejection blocks it.
Open Risk: the critical alert for the earlier 250 USDC transfer attempt.
Show the Reputation page: Nexus is critical / 52, Atlas 59, Sentinel 58 —
reputation moves with verified actions and penalties.

## 3:15–4:00 — Public verification + developer API (Verify / API Docs)

Open `/verify/<agent-id>` in a fresh view: anyone can check an agent's
identity, reputation and anchored history without logging in.
Open API Docs: every endpoint with curl examples; show creating an API key in
Settings and ingesting an activity with `X-API-Key`.
Close: "One core feature actually runs on ME Network — every anchor is
checkpointed against a live Meta Earth block. Contracts are written, compiled
and tested; deployment to the Rollup is the next step once a funded testnet
wallet is available, and the deploy script refuses to fake it."

## If something goes wrong live

- Backend offline banner in the UI → restart backend, demo data still renders.
- Meta Earth slow → anchor shows `pending`; retry — the code returns 502 /
  `pending`, never a fake height. Say so; judges reward the honesty.
