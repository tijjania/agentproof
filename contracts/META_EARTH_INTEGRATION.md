# Meta Earth Integration — AgentProof

## Status (honest)

- ✅ Contracts compile (Solidity 0.8.20) and **56/56 Hardhat tests pass** locally.
- ✅ Meta Earth testnet Hub is **live and reachable** from this environment
  (verified 2026-12-02, height **5,639,316**, `catching_up: false`).
- ❌ **NOT DEPLOYED to the Meta Earth testnet yet.** Phase 5 deployment
  preparation is complete (preflight-validated deploy script, read-only
  verification script covering all three contracts' deployment
  receipts, bytecode, and roles, and the complete deployment runbook
  in `DEPLOYMENT.md` — start there for deployment); deployment itself
  requires a funded dedicated deployer wallet and explicit approval.
  Verification through the configured RPC is RPC-based verification,
  not independent verification; see `DEPLOYMENT.md` for what
  genuinely independent verification requires.
  EVM testnet: chain ID 400, RPC `http://118.175.0.249:8545` (plain HTTP —
  see the RPC trust warning in `DEPLOYMENT.md`). No deployment address or
  transaction hash exists — none is claimed anywhere in this repo.

## Verified network facts (2026-12-02)

| Item | Value |
|---|---|
| Hub chain ID | `mechain_400-1` |
| EVM chain ID | `400` |
| EVM JSON-RPC | `http://118.175.0.249:8545` (plain HTTP; see `DEPLOYMENT.md`) |
| Token | MEC (1 MEC = 1,000,000 umec) |
| Block time | ~3 s |
| Tendermint RPC | https://beta-hub-26657.explorer-testnet.me |
| REST (LCD) | https://beta-hub-1317.explorer-testnet.me |
| Explorer | https://www.explorer-testnet.me |
| Faucet | https://www.mec.me/en-US/faucet |
| Docs | https://docs.mec.me |
| Network details doc | https://docs.mec.me/docs/getting-started-for-developers/network-details/ |
| Live check (2026-12-02T21:42:36Z) | height 5,639,316, `catching_up: false`, moniker `node2`, app `0.37.5` |
| REST latest block hash at that height | `GWeX5Tn7x6Azs+g/pyftZimDmebiToAS1vX8477ZZ+c=` |

## Architecture: how the pieces fit

Meta Earth is a modular network:

1. **Meta Earth Hub — Cosmos SDK / Tendermint chain (`mechain_400-1`).**
   This is the settlement / coordination layer. AgentProof uses it as the
   **checkpoint source**: the backend fetches the live latest block
   (height + hash + time) via the Tendermint RPC `/status` and REST
   `/cosmos/base/tendermint/v1beta1/blocks/latest` endpoints and stores
   that checkpoint on each `Anchor` row. This gives every anchored activity
   a timestamped, publicly verifiable reference to a real Hub block.
   Anchor status in the backend: `pending` → `checkpointed` (Hub block
   recorded) → `broadcast` (only when a real on-chain tx hash exists) → `failed`.

2. **Rollup execution layer — EVM-compatible (JSON-RPC, port 8545 per docs).**
   This is where the Solidity contracts in this directory run:
   `AgentRegistry`, `ActivityAnchor`, `Reputation`. They are deployed with
   Hardhat/ethers against the Rollup's EVM JSON-RPC endpoint — the same
   tooling as any Ethereum-compatible chain. The Hub Tendermint RPC is
   **not** an EVM endpoint and must never be used as an `ME_EVM_RPC_URL`.

3. **Data-availability layer — Celestia-based (per Meta Earth docs).**
   The Rollup posts its data to the DA layer; AgentProof does not interact
   with it directly. It is the reason Rollup state is independently
   verifiable.

```
Agent activity (backend)
   │  SHA-256 hash chain: record_hash = sha256(prev_hash || payload_hash || ts)
   ▼
ActivityAnchor.anchorActivity(agentId, recordHash, prevHash)   ← Rollup EVM
   │  hash-chain enforced on-chain (prevHash must equal last anchor)
   ▼
Anchor row: me_block_height + me_block_hash from live Hub checkpoint
   │  (GET /api/v1/activities/{id}/anchor)
   ▼
Hub checkpoint lookup: https://www.explorer-testnet.me (Hub only;
   not EVM contract verification — see DEPLOYMENT.md)
```

## How the backend checkpoints against live blocks

The backend (`backend/`, see `API_CONTRACT.md`) implements:

- `GET /api/v1/metaearth/status` — live chain status from the Tendermint
  RPC: `chain_id`, `latest_block_height`, `latest_block_hash`,
  `latest_block_time`, `catching_up`, `node_moniker`, `app_version`.
- `GET /api/v1/metaearth/block/{height}` — proxied live block (502 if ME
  is down; never faked).
- `POST /api/v1/activities/{id}/anchor` — fetches the live latest Hub
  block, stores `me_block_height`/`me_block_hash` on the Anchor, sets
  status `checkpointed`, returns the anchor with `tx_hash: null` until a
  real on-chain broadcast happens.

## Faucet steps (testnet MEC)

See `DEPLOYMENT.md` for the full procedure. In short: create **two**
separate testnet wallets — a deployer (contract admin) and a backend
service wallet (anchorer/oracle) — fund both with testnet MEC from
https://www.mec.me/en-US/faucet, put only the deployer key in local
`contracts/.env` as `PRIVATE_KEY`, only the service wallet **address**
there as `SERVICE_WALLET_ADDRESS`, and the service wallet key only in
the Render backend environment as `ME_EVM_PRIVATE_KEY`. Never commit
a key, paste it into chat, or use a mainnet wallet.

## How to deploy (when a funded testnet wallet is available)

`DEPLOYMENT.md` is the complete deployment runbook — wallet creation
and funding, environment variables, deployment and verification
commands, Render backend configuration, and recovery steps. Summary:

```bash
cd contracts
cp .env.example .env   # ME_EVM_RPC_URL, PRIVATE_KEY (dedicated testnet
                       # deployer), SERVICE_WALLET_ADDRESS (backend anchorer)
npm ci
npx hardhat compile
npx hardhat test       # 56 tests must pass first
npx hardhat run scripts/deploy.js --network mechain
npx hardhat run scripts/verify-deployment.js --network mechain
```

The deploy script is preflight-validated (chain ID 400, dev-key
rejection, deployer/anchorer separation, balance) and writes
`deployments/mechain.json` only after on-chain verification of all
three contracts. The verify script re-checks deployment receipts,
bytecode, and roles for AgentRegistry, ActivityAnchor, and
Reputation. That verification is RPC-based — answers come from the
configured RPC endpoint — not independent verification; see
`DEPLOYMENT.md`.

## What is NOT claimed

- No contract is deployed to any Meta Earth network as of this writing.
- No transaction hash, block number, or contract address for Meta Earth
  exists in this repo. Any such value appearing in docs or code is a
  placeholder and is labelled as such.
- The `mechain` network in `hardhat.config.js` uses `ME_EVM_RPC_URL`
  (chain ID 400) — never the Hub Tendermint RPC. The deploy script
  refuses to run without a valid endpoint, deployer key, and separate
  service wallet. See `DEPLOYMENT.md`.

## HARBOR note

HARBOR hackathon: Nov 16 2026 – Jan 15 2027; submission deadline
Dec 21 2026 15:59 UTC; track: AI & Trust Infrastructure. The registration
deadline (Nov 27 2026) has passed — this project does **not** claim to be
registered for HARBOR.
