# AgentProof — Meta Earth EVM Testnet Deployment (Phase 5)

Complete deployment runbook for all three AgentProof contracts —
`AgentRegistry`, `ActivityAnchor`, and `Reputation` — on Meta Earth
EVM Testnet. Commands assume Git Bash (Windows) or any POSIX shell,
run from the `contracts/` directory unless stated otherwise.

**Status: NOT DEPLOYED.** No contract address or transaction hash for
Meta Earth exists yet. This document describes how to deploy and
verify; it does not claim a deployment happened.

## Network facts

| Item | Value |
|---|---|
| Network | Meta Earth EVM Testnet |
| Chain ID | `400` |
| EVM JSON-RPC | `http://118.175.0.249:8545` |
| Solidity | `0.8.20` |
| Framework | Hardhat |
| Faucet | https://www.mec.me/en-US/faucet |
| Hub explorer | https://www.explorer-testnet.me |

The EVM RPC is **separate** from the Hub Tendermint RPC
(`https://beta-hub-26657.explorer-testnet.me`, chain `mechain_400-1`).
Never point Hardhat or the backend EVM config at the Hub RPC, and
never point Hub checkpoint code at the EVM RPC.

> **RPC trust warning:** the EVM endpoint above is plain HTTP on a raw
> IP address. Signed transactions cannot be forged by the RPC, but a
> malicious or compromised endpoint can lie about receipts, chain
> state, and balances. The deploy and verify scripts cross-check
> chain ID, receipt status, deployed bytecode, `anchorer()`,
> `admin()`, and genesis chain head, which limits the damage, but
> prefer an official HTTPS endpoint if Meta Earth publishes one, and
> independently confirm the deployment transaction before trusting it
> (e.g. via a second node or official explorer, if available).

## Roles — keep them separate

| Role | Key location | Powers |
|---|---|---|
| Deployer | `contracts/.env` → `PRIVATE_KEY` (local only) | Contract admin: `setAnchorer`, `setOracle`, registry admin |
| Backend service wallet | Render env `ME_EVM_PRIVATE_KEY` | `ActivityAnchor.anchorer()`, `Reputation.oracle()` — signs anchor transactions from the backend |

Rules enforced by the deploy script preflight:

- Deployer and service wallet **must be different addresses** on
  `mechain`. The backend key lives on a hosted server; it must never
  also be the contract admin.
- The well-known public Hardhat development keys are **rejected** on
  non-local networks.
- No private key is ever hardcoded, logged, or committed. `.env` is
  gitignored.

## 1. Create and fund wallets

Create two fresh testnet-only wallets (never reuse a mainnet wallet).
For example with Hardhat/ethers or MetaMask; store each private key
only where it belongs:

- Deployer key → `contracts/.env` as `PRIVATE_KEY`.
- Service wallet key → Render dashboard as `ME_EVM_PRIVATE_KEY`
  (step 5). Only its **address** goes in `contracts/.env` as
  `SERVICE_WALLET_ADDRESS`.

Fund the **deployer** with testnet MEC from
https://www.mec.me/en-US/faucet (2 MEC/address/day at last check).
The service wallet also needs a small MEC balance to pay gas for
anchor transactions from the backend. Confirm balances before
deploying; the script refuses to run with a zero deployer balance.

## 2. Configure environment

```bash
cd contracts
cp .env.example .env
```

Fill in `.env` (never commit it):

```bash
ME_EVM_RPC_URL=http://118.175.0.249:8545
PRIVATE_KEY=<dedicated testnet deployer key>
SERVICE_WALLET_ADDRESS=<backend service wallet address>
```

## 3. Test, then deploy

```bash
npm ci
npx hardhat compile
npx hardhat test        # 56 tests must pass first
npx hardhat run scripts/deploy.js --network mechain
```

The script, in order:

1. Preflight: env present, deployer key is not a public dev key,
   service wallet valid and different from deployer.
2. Confirms the RPC reports chain ID **400**; refuses otherwise.
3. Checks deployer balance is non-zero.
4. Deploys `AgentRegistry`, `ActivityAnchor(serviceWallet)`,
   `Reputation(serviceWallet)`; waits for each receipt and requires
   status `1` and non-empty deployed bytecode.
5. Verifies on-chain: `anchorer()` == service wallet,
   `admin()` == deployer, genesis chain head empty, anchor count 0,
   `oracle()` == service wallet.
6. Only then writes `deployments/mechain.json` with network, chain
   ID, deployer, service wallet, contract addresses, deployment
   transaction hashes + block numbers + receipt statuses, and the
   `ActivityAnchor` ABI.

If preflight fails, nothing is sent and nothing is written. If a
deployment transaction lands but verification fails, the script
prints the transaction hash and exits with `DEPLOYED_BUT_UNVERIFIED`
— investigate before configuring the backend; do not redeploy blindly
(you would create a second, competing anchor contract).

`deployments/` is gitignored. After a real deployment, record all
three contract addresses and deployment transaction hashes in the
project docs and submission packet manually from
`deployments/mechain.json` — never hand-invent or hand-edit these
values.

## 4. Verify the deployment

Read-only; sends no transactions and needs no keys:

```bash
npx hardhat run scripts/verify-deployment.js --network mechain
# or with explicit targets and no deployment record:
AGENT_REGISTRY_ADDRESS=0x... ACTIVITY_ANCHOR_ADDRESS=0x... \
REPUTATION_ADDRESS=0x... \
AGENT_REGISTRY_DEPLOY_TX=0x... ACTIVITY_ANCHOR_DEPLOY_TX=0x... \
REPUTATION_DEPLOY_TX=0x... \
DEPLOYER_ADDRESS=0x... SERVICE_WALLET_ADDRESS=0x... \
  npx hardhat run scripts/verify-deployment.js --network mechain
```

For **all three contracts** (AgentRegistry, ActivityAnchor,
Reputation) this checks: chain ID 400; deployment transaction exists,
is a contract-creation transaction from the expected deployer, and
its receipt has status 1 with `contractAddress` matching the
expected address; deployed bytecode exists; roles match
(`AgentRegistry.admin()`, `ActivityAnchor.admin()` + `anchorer()`,
`Reputation.admin()` + `oracle()`); ActivityAnchor genesis chain
head is empty. Exit code is non-zero on any failure.

### RPC-based vs independent verification — read this

The script above is **RPC-based verification**: every answer comes
from the single configured RPC endpoint (`ME_EVM_RPC_URL`). It proves
the deployment is consistent with *that endpoint's* view of the
chain. Because the current endpoint is plain HTTP on a raw IP, a
compromised or impersonated endpoint could in principle return
fabricated receipts and role values that all agree with each other.

**Genuinely independent verification** means confirming the same
facts through a channel that does not share that trust assumption:

1. A **second trusted RPC endpoint** operated independently: run the
   same script with `ME_EVM_RPC_URL` pointing at it and confirm
   identical addresses, receipt statuses, bytecode, and roles.
2. An **official block explorer** for the Meta Earth EVM testnet, if
   Meta Earth publishes one: look up each deployment transaction hash
   and contract address there. (The Hub explorer,
   https://www.explorer-testnet.me, covers the Cosmos Hub chain; do
   not assume it indexes EVM contract deployments unless Meta Earth
   documents that it does. No EVM explorer URL is claimed here
   because none has been verified.)

Until one of those is done, describe the deployment as
"RPC-verified", not "independently verified".

## 5. Configure the backend (Render)

Set in the Render dashboard (never in the repo):

```bash
ME_EVM_RPC_URL=http://118.175.0.249:8545
ME_EVM_CHAIN_ID=400
ME_EVM_ACTIVITY_ANCHOR_ADDRESS=<deployed ActivityAnchor address>
ME_EVM_PRIVATE_KEY=<service wallet private key>
```

The backend signer derived from `ME_EVM_PRIVATE_KEY` **must** equal
the contract's `anchorer()`; Phase 4 code checks this before every
broadcast and refuses otherwise. Hub checkpoint configuration
(`ME_HTTP_TIMEOUT` etc.) is separate and unchanged. Do not run
migrations against Neon as part of deployment; the Phase 4 migration
is applied through the normal release process only.

After configuring, anchor one real activity through the API and
confirm: response `status: confirmed`, `verified: true`, a real
`tx_hash`, and `verifyChain` true for the record. That transaction —
not this document — is the deployment evidence.

## Recovery and troubleshooting

- **`NOT_DEPLOYED: deployment preflight failed`** — fix the listed
  env problems; nothing was sent.
- **Wrong chain ID** — the RPC is not Meta Earth EVM testnet (check
  you did not paste the Hub Tendermint RPC). Nothing was sent.
- **Zero deployer balance** — faucet-fund the deployer address the
  script printed, wait for confirmation, rerun.
- **`DEPLOYED_BUT_UNVERIFIED`** — a deployment transaction landed;
  use the printed tx hash, run `verify-deployment.js`, and check
  `anchorer()`/`admin()` before doing anything else. If the anchorer
  is wrong, the admin (deployer) can fix it with `setAnchorer` —
  do not redeploy unless the contract itself is wrong.
- **Backend refuses to anchor ("signer does not match anchorer")** —
  Render `ME_EVM_PRIVATE_KEY` does not correspond to
  `SERVICE_WALLET_ADDRESS` used at deployment. Fix the Render key or
  rotate the anchorer via admin `setAnchorer`.
- **Anchor tx pending/reverted** — Phase 4 persistence/recovery
  handles this: the exact signed transaction is stored before
  broadcast and recovery rebroadcasts only those bytes. Never delete
  the `evm_anchors` row to "retry"; a consumed nonce is never
  silently replaced.
- **Lost deployer key** — admin functions (`setAnchorer`,
  `setOracle`) are lost; anchoring continues with the existing
  anchorer. Redeployment to a new contract would reset the on-chain
  chain head and must be treated as a migration, not a retry.
