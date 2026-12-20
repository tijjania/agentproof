# DoraHacks submission draft — Terminal 3 Build+Scale Agent Micro Grant

Status: DRAFT ONLY. Not registered, not submitted. Deadline 24 Dec 2026 15:59 UTC.
Fill every [placeholder] with real, verified values before submitting; do not
submit with placeholder traction, links, or claims.

## Title

AgentProof Private Checks — prove eligibility without exposing your data

## One-liner

An AI agent answers yes/no eligibility questions about you from a Terminal 3
TEE vault — over 18, eligible country, income band — without ever seeing
your private data, with the agent's reputation and activity publicly
verifiable in AgentProof.

## Description

Creators, freelancers and ambassadors constantly send ID screenshots, dates
of birth, country and income details to brands, communities and grant
programs just to prove they are eligible. That data gets copied, leaked and
reused. AgentProof Private Checks replaces the screenshot with a proof:

1. The user creates a `did:t3n` DID and stores a private eligibility profile
   (country, date of birth, KYC-status field, income band, wallet, handles)
   in a Terminal 3 TEE vault contract (`store` / `check` / `forget`, records
   keyed by `calling_user_did()`, no HTTP egress from the vault).
2. The user grants the AgentProof agent exactly one function — `check` —
   via scoped, revocable member delegation.
3. A verifier asks eligibility questions through a proof link and receives
   booleans only, plus the agent's AgentProof reputation/activity record.
4. The user can revoke the grant or forget the record at any time.

AgentProof is an existing trusted-agent platform (agent registry, ownership
verification, activity records, multi-owner approvals, reputation, risk
classification, public dashboard). Terminal 3 adds the private-data layer it
was missing: delegation, confidential compute, and DID-based identity.

Honest limits: profile fields are self-attested; a "KYC complete" answer
means the user marked it complete — not verified KYC or government-ID
verification. [Update contract/live status truthfully at submission time.]

## Traction (fill with real numbers only)

- Unique DIDs (hashed, public dashboard): [real number + link]
- Checks run on Terminal 3: [real number]
- Grants created / revoked: [real numbers]
- T3 credits consumed / usage report: [from Terminal 3 activity log + signed usage report]
- Demo/local activity is excluded from every number above.

## Links

- Repository: https://github.com/tijjania/agentproof (branch/PR: [link])
- Live demo / landing + traction dashboard: [public URL]
- AgentProof dashboard: https://frontend-tijjania.vercel.app
- Demo video: [link — record real user flow + real dashboard numbers]

## Tags

AI agents, privacy, DID, TEE, Terminal 3, trust infrastructure, eligibility,
creator economy

## Visibility checklist (20%)

- [ ] Follow @terminal3io on X; build-in-public posts tagging @terminal3io
- [ ] Participate in the Developer Telegram group (@terminal3developer)
- [ ] Demo video posted with real traction numbers
- [ ] Onboarding help offered publicly to first users (no fake users, ever)
