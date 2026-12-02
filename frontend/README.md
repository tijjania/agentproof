# AgentProof — Frontend

Next.js 14 (App Router) + TypeScript + React frontend for AgentProof, the
decentralized trust & accountability infrastructure for autonomous AI agents,
built for the Meta Earth HARBOR Hackathon 2026.

## What it is

- **Overview** — stat cards, activities-by-day chart, risk breakdown, recent
  activities, live Meta Earth network health.
- **Agents** — list/search/filter, registration form, per-agent detail with
  reputation gauge, identity, reputation breakdown, verify-ownership and
  Meta Earth anchoring.
- **Activity** — full hash-chained activity history with per-row hash-chain
  verification.
- **Approvals** — multi-owner approval requests with threshold progress and
  wallet-signed votes.
- **Reputation** — leaderboard sorted by score, with the deterministic
  scoring formula documented on the page.
- **Risk Alerts** — rule-based alerts with acknowledgement.
- **Blockchain** — live Meta Earth testnet health (chain `mechain_400-1`) and
  the anchors table. A transaction hash is shown **only** when a real
  broadcast exists; otherwise the anchor is labelled
  “checkpointed, not broadcast”. No transaction hash is ever invented.
- **Public verification** (`/verify/[id]`) — no login required.
- **Settings** — API key create/list/revoke, approval policies, connected
  wallet.
- **API Docs** — full endpoint table from the shared contract plus copyable
  curl examples.

## Stack

- Next.js 14 App Router, TypeScript, React 18
- Custom CSS (`app/globals.css`) — dark professional Web3 SaaS theme
  (indigo/teal), responsive for desktop and mobile. No heavy UI framework.
- `ethers` v6 for wallet connection via `window.ethereum` (MetaMask), plus a
  **Demo wallet** fallback that generates a local ephemeral wallet in memory
  and signs the auth nonce with it. Never asks for a seed phrase; no private
  key is ever stored server-side.

## Run

```bash
npm install
cp .env.example .env   # optional; defaults to http://localhost:8000/api/v1
npm run dev            # http://localhost:3000
npm run build
npm run start          # production server on :3000
```

## Backend

The frontend talks to the FastAPI backend at `NEXT_PUBLIC_API_URL`
(default `http://localhost:8000/api/v1`). See `../API_CONTRACT.md` for the
frozen endpoint/data contract.

**Graceful degradation:** if the backend is unreachable, every page shows a
“Backend offline — demo data” banner and renders built-in demo data
(`lib/demo.ts`, shaped exactly like the contract) so the UI can still be
explored and demoed. Mutating actions (register, vote, anchor, API keys)
are disabled in demo mode.

## Meta Earth (verified live 2026-12-02)

- Chain: `mechain_400-1`, token MEC, ~3s blocks
- Tendermint RPC: `https://beta-hub-26657.explorer-testnet.me`
- REST: `https://beta-hub-1317.explorer-testnet.me`
- Explorer: `https://www.explorer-testnet.me`
- Faucet: `https://www.mec.me/en-US/faucet`

## Project layout

```
app/            App Router pages + layout + TopBar (wallet connect, network badge)
  globals.css   Theme + all component styles
components/     StatCard, AgentCard, ReputationGauge, ActivityTable, ApprovalCard, RiskBadge
lib/
  api.ts        Typed fetch client for every endpoint in the contract
  demo.ts       Demo fallback data (contract-shaped)
  wallet.ts     ethers v6 wallet connect + ephemeral demo wallet + EIP-191 auth
```
