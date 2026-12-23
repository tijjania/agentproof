//! AgentProof Private Checks vault — TEE contract entry points.
//!
//! - `store`  — the data owner, for themselves only (delegated calls refused)
//! - `check`  — the owner, or an agent the owner granted `check`
//! - `forget` — the data owner, for themselves only (delegated calls refused)
//!
//! Records are keyed by hex(calling_user_did) in the tenant map
//! `z:<tid>:vault`, never by a DID taken from input, so an agent can only
//! ever reach the user who granted it. Profile fields are self-attested.
//!
//! STATUS (2026-12-20, this build copy only): reconciled against the
//! official Terminal-3/agent-vault-starter reference ABI
//! (host:interfaces@2.4.0 + host:tenant@2.0.0, Trinity testnet-v1.0.12).
//! The pushed branch source is unchanged; see
//! ../RUST_CONTRACT_BUILD_REPORT.md for every difference. Compiling is
//! not registering: no testnet call has been made with this artifact.

extern crate alloc;

pub mod logic;

#[cfg(target_arch = "wasm32")]
mod guest {
    use alloc::format;
    use alloc::string::{String, ToString};
    use alloc::vec::Vec;

    use serde::Deserialize;

    use crate::logic::{evaluate, validate_profile, Profile, Rules};

    wit_bindgen::generate!({
        world: "private-checks",
        path: "wit",
        generate_all,
    });

    use exports::z::private_checks::contracts::{GenericInput, Guest};
    use host::interfaces::{kv_store, logging};
    use host::tenant::tenant_context;

    fn vault_map() -> String {
        // kv-store takes the full z:<tid>:<map> name; tid is hex of the
        // tenant DID bytes returned by the host.
        format!("z:{}:vault", hex::encode(tenant_context::tenant_did()))
    }

    fn input(req: &GenericInput) -> Result<&[u8], String> {
        req.input
            .as_deref()
            .ok_or_else(|| "missing input".to_string())
    }

    /// Record key: hex(calling_user_did) as bytes. The host returns
    /// Option<list<u8>>; absence is an error, never a fallback key.
    fn subject_key() -> Result<Vec<u8>, String> {
        let did = tenant_context::calling_user_did()
            .ok_or_else(|| "no calling user".to_string())?;
        Ok(hex::encode(did).into_bytes())
    }

    fn self_only_key(op: &str) -> Result<Vec<u8>, String> {
        if tenant_context::is_delegated() {
            return Err(format!("{op} is owner-only"));
        }
        subject_key()
    }

    fn today_days() -> i64 {
        // Cluster-agreed time so every node answers identically.
        (tenant_context::cluster_timestamp_secs() / 86_400) as i64
    }

    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct CheckInput {
        rules: Rules,
    }

    struct Component;

    impl Guest for Component {
        fn store(req: GenericInput) -> Result<Vec<u8>, String> {
            let key = self_only_key("store")?;
            let profile: Profile = serde_json::from_slice(input(&req)?)
                .map_err(|_| "invalid profile JSON".to_string())?;
            validate_profile(&profile, today_days())?;
            let value =
                serde_json::to_vec(&profile).map_err(|_| "encode failed".to_string())?;
            kv_store::put(&vault_map(), &key, &value)?;
            logging::info("store: profile saved")?; // never log a value
            Ok(br#"{"stored":true,"self_attested":true}"#.to_vec())
        }

        fn check(req: GenericInput) -> Result<Vec<u8>, String> {
            let key = subject_key()?;
            let parsed: CheckInput = serde_json::from_slice(input(&req)?)
                .map_err(|_| "invalid check JSON".to_string())?;
            let raw = kv_store::get(&vault_map(), &key)?
                .ok_or_else(|| "no profile stored for this user".to_string())?;
            let profile: Profile = serde_json::from_slice(&raw)
                .map_err(|_| "stored profile unreadable".to_string())?;
            let result = evaluate(&profile, &parsed.rules, today_days())?;
            serde_json::to_vec(&result).map_err(|_| "encode failed".to_string())
        }

        fn forget(_req: GenericInput) -> Result<Vec<u8>, String> {
            let key = self_only_key("forget")?;
            let _deleted = kv_store::delete(&vault_map(), &key)?;
            logging::info("forget: profile deleted")?;
            Ok(br#"{"forgotten":true}"#.to_vec())
        }
    }

    export!(Component);
}
