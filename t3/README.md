# AgentProof Private Checks (Terminal 3)

Plain Node service + Rust TEE vault contract. Full guide:
[`docs/T3_INTEGRATION.md`](../docs/T3_INTEGRATION.md).

```bash
cd t3
npm test          # zero-dependency core/analytics/server tests
npm install       # only needed for live Terminal 3 calls (@terminal3/t3n-sdk)
npm start         # landing page + API on :8787 (NOT_CONFIGURED until env is set)
```

Without credentials the service honestly reports `NOT_CONFIGURED`, serves the
landing page and traction dashboard (zeros), and makes no Terminal 3 calls.
See `.env.example` for the required variables and `scripts/admin-setup.mjs`
for org/agent creation once the operator has claimed a T3 API key.
