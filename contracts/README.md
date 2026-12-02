# AgentProof — Smart Contracts

Solidity contracts + Meta Earth integration for AgentProof (Meta Earth
HARBOR Hackathon 2026). Contracts target the Meta Earth Rollup's
EVM-compatible execution layer; the Cosmos SDK Hub (`mechain_400-1`) is
used as the live checkpoint source. See `META_EARTH_INTEGRATION.md` for
the full architecture and the honest deployment status.

## Deployment status

**NOT_DEPLOYED** — contracts compile and all 19 Hardhat tests pass
locally, but no contract has been deployed to the Meta Earth testnet:
no funded deployer wallet exists in this environment. No address or
transaction hash is claimed anywhere in this repo. Deployment commands
are in `META_EARTH_INTEGRATION.md`.

## Contracts

| Contract | Purpose |
|---|---|
| `contracts/AgentRegistry.sol` | Agent identity: register, EIP-191 ownership verification (`ecrecover`), suspend/reactivate/revoke, multi-owner set + threshold |
| `contracts/ActivityAnchor.sol` | Tamper-evident anchoring: per-agent hash chain (`prevHash` must equal last anchor), `batchAnchor`, `verifyChain`, `getAnchorCount` |
| `contracts/Reputation.sol` | Reputation 0–100, updated only by the authorized oracle (backend) address; `updateScore` reverts >100, `updateScoreClamped` clamps |

### AgentRegistry — key functions

- `registerAgent(bytes32 agentId, address owner, string name, string metadataURI)` — admin only; reverts on duplicate `agentId`.
- `verifyOwnership(bytes32 agentId, bytes32 challengeHash, uint8 v, bytes32 r, bytes32 s)` — EIP-191 `ecrecover`; signer must equal the agent owner; sets `verifiedAt`.
- `recoverSigner(bytes32 challengeHash, uint8 v, bytes32 r, bytes32 s)` — pure helper.
- `suspendAgent / reactivateAgent` — agent owner only.
- `revokeAgent` — admin only.
- `setMultiOwner(bytes32 agentId, address[] owners, uint256 threshold)` — threshold 1..owners.length.
- `getAgent / getMultiOwner / isOwner / exists`.

Events: `AgentRegistered`, `AgentSuspended`, `AgentReactivated`,
`AgentRevoked`, `OwnershipVerified`, `MultiOwnerSet`.

### ActivityAnchor — key functions

- `anchorActivity(bytes32 agentId, bytes32 recordHash, bytes32 prevHash)` — anchorer only; `prevHash` must equal the agent's last anchor (`bytes32(0)` for the first); reverts on duplicates.
- `batchAnchor(bytes32 agentId, bytes32[] recordHashes, bytes32[] prevHashes)` — anchors a chain in order.
- `verifyChain(bytes32 agentId, bytes32 recordHash) → bool`, `getLastAnchor`, `getAnchorCount`, `anchored(recordHash)`.
- `setAnchorer(address)` — admin only.

Event: `ActivityAnchored(agentId, recordHash, prevHash, blockNumber, timestamp)`.

### Reputation — key functions

- `updateScore(bytes32 agentId, uint256 score)` — oracle only; reverts if score > 100.
- `updateScoreClamped(bytes32 agentId, uint256 score)` — oracle only; clamps to 100.
- `getScore / getLastUpdated`, `setOracle(address)` — admin only.

Event: `ScoreUpdated(agentId, oldScore, newScore, timestamp)`.

The backend computes scores with the deterministic formula in
`../API_CONTRACT.md` (start 50; +1/verified action cap +20; +2/granted
approval; −5/flagged; −10/rejected approval; −15/suspended; clamp 0–100)
and mirrors the result on-chain via the oracle address.

## Setup

```bash
cd contracts
npm install
npx hardhat compile
npx hardhat test        # 19 tests, all passing
```

## Deploy (testnet — requires a funded wallet)

```bash
cp .env.example .env    # set ME_RPC_URL (Rollup EVM JSON-RPC, NOT the Hub
                        # Tendermint RPC) and PRIVATE_KEY (testnet only)
npx hardhat run scripts/deploy.js --network mechain
# writes deployments/mechain.json with REAL addresses only;
# exits NOT_DEPLOYED (writes nothing) without RPC/key.
```

See `META_EARTH_INTEGRATION.md` for faucet steps and the full procedure.

## Scripts

- `scripts/deploy.js` — deploys all three contracts, writes
  `deployments/<network>.json` with real addresses only.
- `scripts/anchor.js` — example `anchorActivity` call; prints the real
  tx hash. Requires `deployments/<network>.json` + env vars
  `ANCHOR_AGENT_ID`, `ANCHOR_RECORD_HASH`, `ANCHOR_PREV_HASH`.

## Security notes

- No private keys are stored anywhere in this repo. `.env` is gitignored.
- `PRIVATE_KEY` is used only via environment variables, testnet only.
- Ownership proofs use EIP-191 signatures verified with `ecrecover`;
  the registry never holds agent private keys.
- Only the admin (deployer) can register/revoke agents; only the agent
  owner can suspend/reactivate or set multi-owner config; only the
  designated anchorer can anchor; only the oracle can update scores.
- Input validation: duplicate agentIds, zero addresses, empty names,
  invalid thresholds, out-of-range scores, and broken hash chains all
  revert.

## Test report

```
npx hardhat test  →  19 passing
  ActivityAnchor (7): first anchor, wrong-prev revert, duplicate revert,
    only-anchorer, batch anchor, batch validation, verifyChain
  AgentRegistry (7): register + event, duplicate revert, admin-only,
    EIP-191 ownership verify, non-owner signer reject, suspend/reactivate,
    multi-owner threshold validation
  Reputation (5): update + event, >100 revert, clamp, only-oracle,
    oracle rotation (admin-only)
```
