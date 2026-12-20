import { test } from "node:test";
import assert from "node:assert/strict";
import { ageOn, evaluateChecks, validateProfile, validateRules } from "../src/profile.js";

const TODAY = new Date("2026-12-18T00:00:00Z");
const PROFILE = {
  country: "NG",
  date_of_birth: "2000-06-15",
  kyc_status: "complete",
  income_band: "1000_2999",
  wallet: "0x1234567890abcdef1234567890abcdef12345678",
  handles: { x: "example_user" },
};

test("ageOn handles birthday boundary", () => {
  assert.equal(ageOn("2008-12-18", TODAY), 18);
  assert.equal(ageOn("2008-12-19", TODAY), 17);
  assert.throws(() => ageOn("2027-01-01", TODAY), /date_of_birth/);
  assert.throws(() => ageOn("2000-02-30", TODAY), /date_of_birth/);
});

test("validateProfile accepts a full profile and rejects unknown fields", () => {
  assert.deepEqual(validateProfile(PROFILE, { today: TODAY }), PROFILE);
  assert.throws(() => validateProfile({ ...PROFILE, full_name: "X" }), /full_name: unknown/);
  assert.throws(() => validateProfile({ handles: { myspace: "x" } }), /handles\.myspace/);
  assert.throws(() => validateProfile({}), /at least one field/);
  assert.throws(() => validateProfile({ country: "nga" }), /country/);
  assert.throws(() => validateProfile({ income_band: "rich" }), /income_band/);
  assert.throws(() => validateProfile({ wallet: "0x123" }), /wallet/);
});

test("validation errors never echo the offending value", () => {
  try {
    validateProfile({ country: "SECRETVALUE" });
    assert.fail("should throw");
  } catch (err) {
    assert.ok(!err.message.includes("SECRETVALUE"));
  }
});

test("evaluateChecks answers every rule with booleans only", () => {
  const { answers, self_attested } = evaluateChecks(
    PROFILE,
    {
      min_age: 18,
      country_in: ["NG", "GH"],
      country_not_in: ["US"],
      kyc_complete: true,
      income_band_at_least: "500_999",
      has_wallet: true,
      has_handle: "x",
    },
    { today: TODAY },
  );
  assert.equal(self_attested, true);
  assert.deepEqual(answers, {
    min_age: true,
    country_in: true,
    country_not_in: true,
    kyc_complete: true,
    income_band_at_least: true,
    has_wallet: true,
    has_handle: true,
  });
});

test("failing and missing-field rules answer false, never pass", () => {
  const { answers } = evaluateChecks(
    { country: "US" },
    { min_age: 18, country_in: ["NG"], kyc_complete: true, income_band_at_least: "none" },
    { today: TODAY },
  );
  assert.deepEqual(answers, {
    min_age: false,
    country_in: false,
    kyc_complete: false,
    income_band_at_least: false,
  });
});

test("check output contains no raw profile values", () => {
  const out = JSON.stringify(
    evaluateChecks(PROFILE, { min_age: 18, country_in: ["NG"], has_handle: "x" }, { today: TODAY }),
  );
  for (const raw of ["NG", "2000-06-15", "1000_2999", PROFILE.wallet, "example_user", "complete"]) {
    assert.ok(!out.includes(raw), `leaked ${raw}`);
  }
});

test("validateRules rejects unknown rules and bad shapes", () => {
  assert.throws(() => validateRules({ exact_age: true }), /exact_age: unknown/);
  assert.throws(() => validateRules({ min_age: -1 }), /min_age/);
  assert.throws(() => validateRules({ country_in: [] }), /country_in/);
  assert.throws(() => validateRules({ kyc_complete: false }), /kyc_complete/);
  assert.throws(() => validateRules({}), /at least one rule/);
});
