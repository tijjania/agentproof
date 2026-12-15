# Phase 6 — Real Meta Earth On-Chain Verification: Readiness Report

Status: **Partially complete — blocked on authorized deployment.**
Everything that can be verified without broadcasting has been
verified. No contract is deployed on Meta Earth EVM Testnet yet, no
deployment or anchor transaction exists, and none is claimed.

## What is verified (evidence)

- Contracts compile (Solidity 0.8.20); **56 Hardhat tests pass**,
  including deployment-script preflight, dev-key rejection,
  deployer/anchorer separation, receipt/bytecode/role verification
  for all three contracts (AgentRegistry, ActivityAnchor, Reputation).
- Backend **94 tests pass, 1 skipped** (83 pre-existing + 11 new
  Phase 6 failure-mode tests; the skip is the gated local-Hardhat
  integration test, `RUN_LOCAL_EVM_INTEGRATION=1`).
- EVM anchoring flow covered by tests: transaction construction and
  signing, nonce serialization under concurrency, prepared-transaction
  persistence before broadcast, pending/uncertain broadcast recovery,
  exact-bytes rebroadcast, consumed-nonce refusal, receipt
  authentication (hash/destination/sender), canonical block checks,
  contract membership (`verifyChain`), chain-head ordering,
  idempotency, unauthorized/pending-approval rejection, RPC timeout /
  connection / HTTP / malformed-response sanitization, wrong-chain
  refusal before signing.
- Hub checkpointing (`mechain_400-1`, Tendermint RPC/REST) is a
  separate code path from EVM anchoring (chain ID 400) and is never
  labelled as an EVM transaction. Environment variables stay separate:
  `ME_RPC_URL`, `ME_REST_URL`, `ME_EVM_RPC_URL`, `ME_EVM_CHAIN_ID`,
  `ME_EVM_ACTIVITY_ANCHOR_ADDRESS`, `ME_EVM_PRIVATE_KEY`.
- Record-hash vs payload verification: the backend stores hashes, not
  original payloads. Verification proves a record hash is in the
  on-chain chain (`verifyChain`) and matches the stored activity
  chain; it does **not** independently recompute the payload, and no
  document or UI claims otherwise.

## Known limitations

- **Plain-HTTP RPC:** the EVM endpoint `http://118.175.0.249:8545` is
  unauthenticated HTTP on a raw IP. Signed transactions cannot be
  forged by the endpoint, but it can lie about receipts, state, and
  balances. All script verification is therefore **RPC-based**, not
  independent. No second trusted RPC or official EVM explorer has
  been verified as available; none is claimed. Prefer an official
  HTTPS endpoint if Meta Earth publishes one.
- **Reverted transactions are terminal:** a reverted anchor tx leaves
  the activity un-anchorable without manual intervention (safe, but
  not self-healing).
- **Postgres advisory locks** are exercised in production shape but
  the local test suite runs SQLite locking; no lock timeout is set.
- Dependency audit: `npm audit --omit=dev` = 0. Remaining dev-only
  advisories: elliptic 6.6.1 (no patched release) and legacy glob
  chains (forcing glob ≥14 would break callback-API consumers).

## Deployment checklist (requires explicit user authorization)

Nothing below has been done. Do not broadcast until the user
authorizes deployment and both wallets are funded.

1. Create two fresh testnet-only wallets: deployer (admin) and
   backend service wallet (anchorer/oracle). Never reuse mainnet
   wallets; never paste keys into chat.
2. Fund both from https://www.mec.me/en-US/faucet.
3. `contracts/.env`: `ME_EVM_RPC_URL`, `PRIVATE_KEY` (deployer),
   `SERVICE_WALLET_ADDRESS` (address only).
4. `cd contracts && npm ci && npx hardhat compile && npx hardhat test`
   (56 passing required).
5. `npx hardhat run scripts/deploy.js --network mechain`
   (preflight: chain 400, dev-key rejection, role separation, balance;
   record written only after receipt/bytecode/role/genesis checks).
6. `npx hardhat run scripts/verify-deployment.js --network mechain`
   (RPC-based verification of all three contracts).
7. Independently confirm via a second trusted RPC or official
   explorer if one becomes available; until then describe the
   deployment as RPC-verified only.
8. Render backend env: `ME_EVM_RPC_URL`, `ME_EVM_CHAIN_ID=400`,
   `ME_EVM_ACTIVITY_ANCHOR_ADDRESS`, `ME_EVM_PRIVATE_KEY` (service
   wallet). Hub variables unchanged.
9. Anchor one real approved activity via
   `POST /activities/{id}/anchor/evm`; confirm `status: confirmed`,
   real `tx_hash`, `verified: true`, and `verifyChain` true.
10. Record the three addresses and deployment tx hashes in docs and
    the submission packet from `deployments/mechain.json` only.

Phase 6 completes only after steps 5–9 produce a real deployment
transaction hash, successful receipt, verified bytecode, chain ID
400, and `anchorer()` matching the backend signer.
