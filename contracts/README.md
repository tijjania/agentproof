# AgentProof — Smart Contracts

Solidity contracts + Meta Earth integration for AgentProof (Meta Earth
HARBOR Hackathon 2026). Contracts target the Meta Earth Rollup's
EVM-compatible execution layer; the Cosmos SDK Hub (`mechain_400-1`) is
used as the live checkpoint source. See `META_EARTH_INTEGRATION.md` for
the full architecture and the honest deployment status.

## Deployment status

**NOT_DEPLOYED** — contracts compile and all 56 Hardhat tests pass
locally, but no contract has been deployed to the Meta Earth testnet:
no funded deployer wallet exists in this environment. No address or
transaction hash is claimed anywhere in this repo. `DEPLOYMENT.md`
is the complete deployment runbook.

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
npm ci
npx hardhat compile
npx hardhat test        # 56 tests, all passing
```

## Deploy (testnet — requires a funded wallet)

Commands below assume Git Bash (Windows) or any POSIX shell.
`DEPLOYMENT.md` is the complete runbook — read it before deploying.

```bash
cp .env.example .env    # ME_EVM_RPC_URL, PRIVATE_KEY (dedicated testnet
                        # deployer), SERVICE_WALLET_ADDRESS (backend anchorer)
npm ci
npx hardhat compile
npx hardhat test        # 56 tests must pass first
npx hardhat run scripts/deploy.js --network mechain
npx hardhat run scripts/verify-deployment.js --network mechain
# Preflight-validated; writes deployments/mechain.json only after
# on-chain verification. Full runbook: DEPLOYMENT.md.
```

See `DEPLOYMENT.md` for the complete deployment runbook (wallet
setup, funding, deployment, verification, backend configuration,
recovery) and `META_EARTH_INTEGRATION.md` for the architecture.

## Scripts

- `scripts/deploy.js` — preflight-validated deployment of all three
  contracts with post-deployment on-chain verification; writes
  `deployments/<network>.json` (addresses, tx hashes, ABI) only after
  verification passes.
- `scripts/verify-deployment.js` — read-only verification of all three
  deployed contracts (AgentRegistry, ActivityAnchor, Reputation):
  deployment transaction receipts (status 1, contract-creation
  destination, receipt contractAddress), deployed bytecode, and
  contract roles (admin, anchorer, oracle), plus ActivityAnchor
  genesis chain head. Targets come from `deployments/<network>.json`
  or explicit `*_ADDRESS` / `*_DEPLOY_TX` / `DEPLOYER_ADDRESS` /
  `SERVICE_WALLET_ADDRESS` env vars. This is RPC-based verification:
  every answer comes from the configured RPC endpoint, so it proves
  consistency with that endpoint's view of the chain — it is not
  independent verification. See `DEPLOYMENT.md`, the complete
  deployment runbook, for what genuinely independent verification
  requires (a second trusted RPC or an official explorer).
- `scripts/lib/deploy-utils.js` — pure validation/record/verification
  helpers, unit-tested in `test/DeployUtils.test.js`.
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
npx hardhat test  →  56 passing
  ActivityAnchor, AgentRegistry, Reputation: contract behaviour
  DeployUtils: env/chain-ID validation, dev-key rejection,
    deployer/anchorer separation, deployment record, verification
  Deployment: local deploy with separate deployer/anchorer,
    constructor validation, anchorer-only anchoring
  VerifyDeployment (16): deployment receipt checks (missing tx,
    missing/failed receipt, wrong contractAddress, non-creation tx,
    wrong deployer), bytecode and role verification, env/record
    target resolution, full local three-contract verification
```
