// Pure eligibility core for AgentProof Private Checks.
//
// This module has no I/O and no Terminal 3 dependency. The same schema and
// rules are implemented inside the TEE contract (t3/contract/src/logic.rs);
// this copy exists so the service can validate rule requests before a metered
// T3 call and so the logic is unit-testable without a live T3 node.
//
// Privacy contract: validateProfile() may see raw values (it runs where the
// user submitted them / inside the enclave), but evaluateChecks() returns
// ONLY booleans keyed by rule name. Raw profile values never appear in a
// check result, an error message, or a log line.
//
// Honesty contract: every field is SELF-ATTESTED by the user unless a
// separate verification (proven email, wallet signature) is recorded
// elsewhere. `kyc_status: "complete"` means the user marked it complete; it
// is never verified KYC and must not be presented as such.

export const INCOME_BANDS = Object.freeze([
  "none",
  "under_500",
  "500_999",
  "1000_2999",
  "3000_4999",
  "5000_plus",
]);

export const KYC_STATUSES = Object.freeze(["not_started", "pending", "complete"]);

const PROFILE_FIELDS = new Set([
  "country",
  "date_of_birth",
  "kyc_status",
  "income_band",
  "wallet",
  "handles",
]);

const HANDLE_FIELDS = new Set(["x", "telegram", "github", "discord"]);
const RULE_FIELDS = new Set([
  "min_age",
  "country_in",
  "country_not_in",
  "kyc_complete",
  "income_band_at_least",
  "has_wallet",
  "has_handle",
]);

const COUNTRY_RE = /^[A-Z]{2}$/;
const DOB_RE = /^\d{4}-\d{2}-\d{2}$/;
const WALLET_RE = /^0x[0-9a-fA-F]{40}$/;
const HANDLE_RE = /^[A-Za-z0-9_.-]{1,64}$/;

export class ValidationError extends Error {
  constructor(field, message) {
    // Field name only — never the offending value.
    super(`invalid ${field}: ${message}`);
    this.name = "ValidationError";
    this.field = field;
  }
}

function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseDob(value) {
  if (typeof value !== "string" || !DOB_RE.test(value)) {
    throw new ValidationError("date_of_birth", "expected YYYY-MM-DD");
  }
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    throw new ValidationError("date_of_birth", "not a real calendar date");
  }
  return date;
}

/** Age in whole years on `today` (Date). Throws on future/implausible DOB. */
export function ageOn(dateOfBirth, today = new Date()) {
  const dob = parseDob(dateOfBirth);
  const now = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
  );
  if (dob > now) throw new ValidationError("date_of_birth", "in the future");
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const beforeBirthday =
    now.getUTCMonth() < dob.getUTCMonth() ||
    (now.getUTCMonth() === dob.getUTCMonth() && now.getUTCDate() < dob.getUTCDate());
  if (beforeBirthday) age -= 1;
  if (age > 130) throw new ValidationError("date_of_birth", "implausible age");
  return age;
}

/**
 * Validate a private profile. Unknown fields are rejected outright so a
 * client can never smuggle extra PII into the vault. Returns a normalized
 * copy containing only known fields that were present.
 */
export function validateProfile(input, { today = new Date() } = {}) {
  if (!isPlainObject(input)) throw new ValidationError("profile", "expected an object");
  for (const key of Object.keys(input)) {
    if (!PROFILE_FIELDS.has(key)) throw new ValidationError(key, "unknown field");
  }
  const out = {};

  if (input.country !== undefined) {
    if (typeof input.country !== "string" || !COUNTRY_RE.test(input.country)) {
      throw new ValidationError("country", "expected ISO 3166-1 alpha-2, uppercase");
    }
    out.country = input.country;
  }
  if (input.date_of_birth !== undefined) {
    ageOn(input.date_of_birth, today); // validates format, reality, plausibility
    out.date_of_birth = input.date_of_birth;
  }
  if (input.kyc_status !== undefined) {
    if (!KYC_STATUSES.includes(input.kyc_status)) {
      throw new ValidationError("kyc_status", `expected one of ${KYC_STATUSES.join(", ")}`);
    }
    out.kyc_status = input.kyc_status;
  }
  if (input.income_band !== undefined) {
    if (!INCOME_BANDS.includes(input.income_band)) {
      throw new ValidationError("income_band", `expected one of ${INCOME_BANDS.join(", ")}`);
    }
    out.income_band = input.income_band;
  }
  if (input.wallet !== undefined) {
    if (typeof input.wallet !== "string" || !WALLET_RE.test(input.wallet)) {
      throw new ValidationError("wallet", "expected an EVM address");
    }
    out.wallet = input.wallet;
  }
  if (input.handles !== undefined) {
    if (!isPlainObject(input.handles)) {
      throw new ValidationError("handles", "expected an object");
    }
    const handles = {};
    for (const [key, value] of Object.entries(input.handles)) {
      if (!HANDLE_FIELDS.has(key)) throw new ValidationError(`handles.${key}`, "unknown field");
      if (typeof value !== "string" || !HANDLE_RE.test(value)) {
        throw new ValidationError(`handles.${key}`, "expected a plain handle, no URL");
      }
      handles[key] = value;
    }
    out.handles = handles;
  }
  if (Object.keys(out).length === 0) {
    throw new ValidationError("profile", "at least one field is required");
  }
  return out;
}

function validateCountryList(field, value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 250) {
    throw new ValidationError(field, "expected a non-empty array of country codes");
  }
  for (const code of value) {
    if (typeof code !== "string" || !COUNTRY_RE.test(code)) {
      throw new ValidationError(field, "expected ISO 3166-1 alpha-2 codes, uppercase");
    }
  }
  return [...new Set(value)];
}

/** Validate a rule request. Returns a normalized copy; unknown rules rejected. */
export function validateRules(input) {
  if (!isPlainObject(input)) throw new ValidationError("rules", "expected an object");
  for (const key of Object.keys(input)) {
    if (!RULE_FIELDS.has(key)) throw new ValidationError(key, "unknown rule");
  }
  const out = {};
  if (input.min_age !== undefined) {
    if (!Number.isInteger(input.min_age) || input.min_age < 0 || input.min_age > 130) {
      throw new ValidationError("min_age", "expected an integer 0-130");
    }
    out.min_age = input.min_age;
  }
  if (input.country_in !== undefined) out.country_in = validateCountryList("country_in", input.country_in);
  if (input.country_not_in !== undefined) {
    out.country_not_in = validateCountryList("country_not_in", input.country_not_in);
  }
  if (input.kyc_complete !== undefined) {
    if (input.kyc_complete !== true) throw new ValidationError("kyc_complete", "expected true");
    out.kyc_complete = true;
  }
  if (input.income_band_at_least !== undefined) {
    if (!INCOME_BANDS.includes(input.income_band_at_least)) {
      throw new ValidationError("income_band_at_least", `expected one of ${INCOME_BANDS.join(", ")}`);
    }
    out.income_band_at_least = input.income_band_at_least;
  }
  if (input.has_wallet !== undefined) {
    if (input.has_wallet !== true) throw new ValidationError("has_wallet", "expected true");
    out.has_wallet = true;
  }
  if (input.has_handle !== undefined) {
    if (!HANDLE_FIELDS.has(input.has_handle)) {
      throw new ValidationError("has_handle", `expected one of ${[...HANDLE_FIELDS].join(", ")}`);
    }
    out.has_handle = input.has_handle;
  }
  if (Object.keys(out).length === 0) {
    throw new ValidationError("rules", "at least one rule is required");
  }
  return out;
}

/**
 * Evaluate rules against a validated profile. Returns ONLY
 * `{ answers: { <rule>: boolean }, self_attested: true }`.
 * A rule about a field the profile does not contain answers false —
 * absence is never treated as a pass, and the answer does not reveal
 * whether the field exists beyond that single boolean.
 */
export function evaluateChecks(profile, rules, { today = new Date() } = {}) {
  const p = validateProfile(profile, { today });
  const r = validateRules(rules);
  const answers = {};
  if (r.min_age !== undefined) {
    answers.min_age = p.date_of_birth !== undefined && ageOn(p.date_of_birth, today) >= r.min_age;
  }
  if (r.country_in !== undefined) {
    answers.country_in = p.country !== undefined && r.country_in.includes(p.country);
  }
  if (r.country_not_in !== undefined) {
    answers.country_not_in = p.country !== undefined && !r.country_not_in.includes(p.country);
  }
  if (r.kyc_complete !== undefined) {
    answers.kyc_complete = p.kyc_status === "complete";
  }
  if (r.income_band_at_least !== undefined) {
    answers.income_band_at_least =
      p.income_band !== undefined &&
      INCOME_BANDS.indexOf(p.income_band) >= INCOME_BANDS.indexOf(r.income_band_at_least);
  }
  if (r.has_wallet !== undefined) answers.has_wallet = p.wallet !== undefined;
  if (r.has_handle !== undefined) {
    answers.has_handle = Boolean(p.handles && p.handles[r.has_handle]);
  }
  return { answers, self_attested: true };
}
