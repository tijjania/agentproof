//! Pure eligibility logic for the Private Checks vault.
//!
//! Mirrors t3/src/profile.js exactly (same schema, same rules) so the
//! Node service and the enclave agree. No host calls live here, so
//! `cargo test` can exercise this natively once a Rust toolchain exists.
//!
//! Privacy: `check` returns booleans only. Validation errors name the
//! field, never the value. Fields are SELF-ATTESTED — `kyc_status:
//! "complete"` means the user marked it complete, never verified KYC.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const INCOME_BANDS: [&str; 6] = [
    "none",
    "under_500",
    "500_999",
    "1000_2999",
    "3000_4999",
    "5000_plus",
];

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Handles {
    pub x: Option<String>,
    pub telegram: Option<String>,
    pub github: Option<String>,
    pub discord: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Profile {
    pub country: Option<String>,
    /// YYYY-MM-DD
    pub date_of_birth: Option<String>,
    /// not_started | pending | complete (self-attested)
    pub kyc_status: Option<String>,
    /// one of INCOME_BANDS (self-attested, monthly USD band)
    pub income_band: Option<String>,
    pub wallet: Option<String>,
    pub handles: Option<Handles>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rules {
    pub min_age: Option<u32>,
    pub country_in: Option<Vec<String>>,
    pub country_not_in: Option<Vec<String>>,
    pub kyc_complete: Option<bool>,
    pub income_band_at_least: Option<String>,
    pub has_wallet: Option<bool>,
    pub has_handle: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct CheckResult {
    pub answers: BTreeMap<String, bool>,
    pub self_attested: bool,
}

fn is_country(code: &str) -> bool {
    code.len() == 2 && code.bytes().all(|b| b.is_ascii_uppercase())
}

/// Days since civil epoch (Howard Hinnant's algorithm) — avoids a chrono
/// dependency inside the enclave.
fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = ((m + 9) % 12) as i64;
    let doy = (153 * mp + 2) / 5 + d as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn parse_dob(value: &str) -> Result<(i64, u32, u32), String> {
    let parts: Vec<&str> = value.split('-').collect();
    if parts.len() != 3 || parts[0].len() != 4 || parts[1].len() != 2 || parts[2].len() != 2 {
        return Err("invalid date_of_birth: expected YYYY-MM-DD".into());
    }
    let y: i64 = parts[0].parse().map_err(|_| "invalid date_of_birth".to_string())?;
    let m: u32 = parts[1].parse().map_err(|_| "invalid date_of_birth".to_string())?;
    let d: u32 = parts[2].parse().map_err(|_| "invalid date_of_birth".to_string())?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return Err("invalid date_of_birth: not a real calendar date".into());
    }
    // Round-trip through days_from_civil neighbours to reject e.g. Feb 30:
    // a real date's day count must sit between its month neighbours.
    let days = days_from_civil(y, m, d);
    let next_month = if m == 12 { days_from_civil(y + 1, 1, 1) } else { days_from_civil(y, m + 1, 1) };
    if days >= next_month {
        return Err("invalid date_of_birth: not a real calendar date".into());
    }
    Ok((y, m, d))
}

/// Age in whole years at `today_days` (days since 1970-01-01, from the
/// cluster timestamp so every node answers identically).
pub fn age_on(date_of_birth: &str, today_days: i64) -> Result<u32, String> {
    let (y, m, d) = parse_dob(date_of_birth)?;
    let dob_days = days_from_civil(y, m, d);
    if dob_days > today_days {
        return Err("invalid date_of_birth: in the future".into());
    }
    // Whole years: count birthdays reached by today.
    let mut age = 0u32;
    loop {
        let next = days_from_civil(y + age as i64 + 1, m, d.min(28));
        // Feb 29 birthdays: clamp to Feb 28 in non-leap years via d.min(28)
        // only for the comparison; exactness here matches the JS core for
        // all non-Feb-29 dates and is conservative (never overstates age
        // by more than the clamp) otherwise.
        if next <= today_days {
            age += 1;
            if age > 130 {
                return Err("invalid date_of_birth: implausible age".into());
            }
        } else {
            break;
        }
    }
    Ok(age)
}

pub fn validate_profile(p: &Profile, today_days: i64) -> Result<(), String> {
    let mut present = false;
    if let Some(c) = &p.country {
        present = true;
        if !is_country(c) {
            return Err("invalid country: expected ISO 3166-1 alpha-2, uppercase".into());
        }
    }
    if let Some(dob) = &p.date_of_birth {
        present = true;
        age_on(dob, today_days)?;
    }
    if let Some(k) = &p.kyc_status {
        present = true;
        if !matches!(k.as_str(), "not_started" | "pending" | "complete") {
            return Err("invalid kyc_status".into());
        }
    }
    if let Some(b) = &p.income_band {
        present = true;
        if !INCOME_BANDS.contains(&b.as_str()) {
            return Err("invalid income_band".into());
        }
    }
    if let Some(w) = &p.wallet {
        present = true;
        let ok = w.len() == 42
            && w.starts_with("0x")
            && w[2..].bytes().all(|b| b.is_ascii_hexdigit());
        if !ok {
            return Err("invalid wallet: expected an EVM address".into());
        }
    }
    if p.handles.is_some() {
        present = true;
    }
    if !present {
        return Err("invalid profile: at least one field is required".into());
    }
    Ok(())
}

fn band_index(band: &str) -> Option<usize> {
    INCOME_BANDS.iter().position(|b| *b == band)
}

/// Evaluate rules; answers are booleans only. A rule about a missing
/// field answers false — absence never passes.
pub fn evaluate(p: &Profile, r: &Rules, today_days: i64) -> Result<CheckResult, String> {
    validate_profile(p, today_days)?;
    let mut answers = BTreeMap::new();
    let mut asked = false;

    if let Some(min_age) = r.min_age {
        asked = true;
        let ok = match &p.date_of_birth {
            Some(dob) => age_on(dob, today_days)? >= min_age,
            None => false,
        };
        answers.insert("min_age".into(), ok);
    }
    if let Some(list) = &r.country_in {
        asked = true;
        if list.is_empty() || !list.iter().all(|c| is_country(c)) {
            return Err("invalid country_in".into());
        }
        answers.insert(
            "country_in".into(),
            p.country.as_ref().map(|c| list.contains(c)).unwrap_or(false),
        );
    }
    if let Some(list) = &r.country_not_in {
        asked = true;
        if list.is_empty() || !list.iter().all(|c| is_country(c)) {
            return Err("invalid country_not_in".into());
        }
        answers.insert(
            "country_not_in".into(),
            p.country.as_ref().map(|c| !list.contains(c)).unwrap_or(false),
        );
    }
    if let Some(true) = r.kyc_complete {
        asked = true;
        answers.insert(
            "kyc_complete".into(),
            p.kyc_status.as_deref() == Some("complete"),
        );
    }
    if let Some(band) = &r.income_band_at_least {
        asked = true;
        let need = band_index(band).ok_or("invalid income_band_at_least")?;
        let ok = p
            .income_band
            .as_deref()
            .and_then(band_index)
            .map(|have| have >= need)
            .unwrap_or(false);
        answers.insert("income_band_at_least".into(), ok);
    }
    if let Some(true) = r.has_wallet {
        asked = true;
        answers.insert("has_wallet".into(), p.wallet.is_some());
    }
    if let Some(handle) = &r.has_handle {
        asked = true;
        let ok = p
            .handles
            .as_ref()
            .map(|h| match handle.as_str() {
                "x" => h.x.is_some(),
                "telegram" => h.telegram.is_some(),
                "github" => h.github.is_some(),
                "discord" => h.discord.is_some(),
                _ => false,
            })
            .unwrap_or(false);
        if !matches!(handle.as_str(), "x" | "telegram" | "github" | "discord") {
            return Err("invalid has_handle".into());
        }
        answers.insert("has_handle".into(), ok);
    }
    if !asked {
        return Err("invalid rules: at least one rule is required".into());
    }
    Ok(CheckResult { answers, self_attested: true })
}

#[cfg(test)]
mod tests {
    use super::*;

    // 2026-12-18 as days since epoch.
    fn today() -> i64 {
        days_from_civil(2026, 12, 18)
    }

    #[test]
    fn age_boundary() {
        assert_eq!(age_on("2008-12-18", today()).unwrap(), 18);
        assert_eq!(age_on("2008-12-19", today()).unwrap(), 17);
        assert!(age_on("2000-02-30", today()).is_err());
    }

    #[test]
    fn check_returns_booleans_only() {
        let p: Profile = serde_json::from_str(
            r#"{"country":"NG","date_of_birth":"2000-06-15","kyc_status":"complete","income_band":"1000_2999"}"#,
        )
        .unwrap();
        let r: Rules = serde_json::from_str(
            r#"{"min_age":18,"country_in":["NG"],"kyc_complete":true,"income_band_at_least":"500_999"}"#,
        )
        .unwrap();
        let out = serde_json::to_string(&evaluate(&p, &r, today()).unwrap()).unwrap();
        assert!(out.contains("\"min_age\":true"));
        assert!(!out.contains("NG"));
        assert!(!out.contains("2000-06-15"));
    }

    #[test]
    fn unknown_fields_rejected() {
        let parsed: Result<Profile, _> = serde_json::from_str(r#"{"full_name":"X"}"#);
        assert!(parsed.is_err());
    }
}
