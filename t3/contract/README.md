# Private Checks vault — Terminal 3 TEE contract

Rust → WASM component implementing `store` / `check` / `forget` for
AgentProof Private Checks, following the official Terminal 3 walkthrough
("Write your TEE contract", docs.terminal3.io).

## Honest status

**This contract has not been compiled.** The authoring VM has no cargo/rustc,
and the vendored host WIT packages (`wit/deps/`, `host:interfaces` +
`host:tenant` from the Trinity release the public testnet runs) are not
included in this repo. The pure logic in `src/logic.rs` mirrors the tested
Node core (`t3/src/profile.js`) and carries its own unit tests, but neither
`cargo test` nor a WASM build has run yet. Do not claim otherwise.

## Build + register sequence (operator machine with Rust)

1. Install Rust + the WASM target:
   `rustup target add wasm32-wasip2`
2. Clone the official reference vault from the walkthrough and copy its
   `wit/deps/` into `t3/contract/wit/deps/` (host ABI for the current
   testnet release). Reconcile `wit/world.wit` import names and the
   generated binding paths in `src/lib.rs` against that release — ABI drift
   between releases is expected; the walkthrough is the source of truth.
3. `cargo test` — logic tests natively.
4. `cargo build --release --target wasm32-wasip2`
5. Create the tenant KV map the contract uses (`vault`) and register the
   contract with the SDK (`tenant.contracts.register({ tail, version, wasm })`
   or the `t3n` CLI), per the walkthrough's register/invoke steps. The map
   must exist before the contract reads or writes it, with the contract
   granted access in the map ACL.
6. Record the resulting contract id + version as `T3_CONTRACT_ID` /
   `T3_CONTRACT_VERSION` in the service environment (see `t3/.env.example`).
7. Smoke-test end to end on testnet with your own DID: store → grant →
   agent `invoke()` check → revoke → forget. Only then onboard real users.

## Design rules kept from the walkthrough

- Records keyed by `hex(calling_user_did())`, never a DID from input.
- `store`/`forget` refuse delegated calls; `check` is the only grantable
  function and returns booleans only.
- No `http` host import: vault data cannot be sent anywhere.
- Errors name the field, never the value. Nothing sensitive in logs.
- Profile fields are self-attested; `kyc_status: "complete"` is never
  verified KYC.


---

## Build status (2026-12-20) — supersedes "Honest status" above

On 2026-12-20 this source was
reconciled to the official `Terminal-3/agent-vault-starter` ABI
(`wit/deps/` vendored: host:interfaces@2.4.0, host:tenant@2.0.0),
`cargo test` passed 3/3, and
`cargo build --release --target wasm32-wasip2` produced
`target/wasm32-wasip2/release/private_checks_vault.wasm`
(176,012 bytes, SHA-256
`5b3bb4c49ad9b34927190c0c0b1b93e72ba7dc02d7fec1f749a3e03363c8c228`).
`src/logic.rs` is byte-identical to the pushed source. Compiling is not
registering: nothing was registered or invoked on testnet. `LICENSE`/`NOTICE` here are the
Apache-2.0 attribution for the vendored official `wit/deps/`.
