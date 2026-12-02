# Meta Earth Integration — AgentProof

## Status (honest)

- ✅ Contracts compile (Solidity 0.8.20) and **19/19 Hardhat tests pass** locally.
- ✅ Meta Earth testnet Hub is **live and reachable** from this environment
  (verified 2026-12-02, height **5,639,316**, `catching_up: false`).
- ❌ **NOT DEPLOYED to the Meta Earth testnet yet.** No funded deployer
  wallet exists in this environment, and the Rollup EVM JSON-RPC endpoint
  URL is not published in the verified facts available to us. No deployment
  address or transaction hash exists — none is claimed anywhere in this repo.
  See "How to deploy" below for the exact steps once a funded testnet wallet
  is available.

## Verified network facts (2026-12-02)

| Item | Value |
|---|---|
| Chain ID | `mechain_400-1` |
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
   **not** an EVM endpoint and must never be used as an `ME_RPC_URL`.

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
Explorer verification: https://www.explorer-testnet.me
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

1. Create a wallet (e.g. MetaMask, or `cast wallet new` / Hardhat account).
2. Go to https://www.mec.me/en-US/faucet and request testnet MEC for the
   deployer address.
3. Confirm the balance on https://www.explorer-testnet.me.
4. Export the deployer private key **only into a local `.env`** (never
   commit it, never paste it into chat, never use a mainnet key).

## How to deploy (when a funded testnet wallet is available)

```bash
cd contracts
cp .env.example .env        # fill in ME_RPC_URL + PRIVATE_KEY (testnet only)
npm install
npx hardhat compile
npx hardhat test            # 19 tests must pass first

# 1. Confirm the Rollup EVM JSON-RPC URL from https://docs.mec.me
#    (it is NOT the Hub Tendermint RPC https://beta-hub-26657...).
# 2. Set ME_RPC_URL to that Rollup endpoint in .env.
npx hardhat run scripts/deploy.js --network mechain
#    → writes deployments/mechain.json ONLY with real returned addresses.
#    → if the RPC/key is missing it exits NOT_DEPLOYED and writes nothing.

# Example anchor (after deployment):
ANCHOR_AGENT_ID=0x... ANCHOR_RECORD_HASH=0x... \
  npx hardhat run scripts/anchor.js --network mechain
#    → prints the REAL tx hash from the network.
```

After a real deployment, update `deployments/mechain.json` (generated by the
script — never hand-edited) and record the addresses + explorer links in
`README.md` and the project summary. Until then, every deployment field in
this repo reads `NOT_DEPLOYED`.

## What is NOT claimed

- No contract is deployed to any Meta Earth network as of 2026-12-02.
- No transaction hash, block number, or contract address for Meta Earth
  exists in this repo. Any such value appearing in docs or code is a
  placeholder and is labelled as such.
- The `mechain` network entry in `hardhat.config.js` defaults its URL to
  the Hub Tendermint RPC only as a placeholder so the config loads; the
  deploy script refuses to run against it without a real EVM endpoint and
  key. Replace `ME_RPC_URL` with the Rollup JSON-RPC URL before deploying.

## HARBOR note

HARBOR hackathon: Nov 16 2026 – Jan 15 2027; submission deadline
Dec 21 2026 15:59 UTC; track: AI & Trust Infrastructure. The registration
deadline (Nov 27 2026) has passed — this project does **not** claim to be
registered for HARBOR.
