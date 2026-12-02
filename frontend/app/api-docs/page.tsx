"use client";
import { useState } from "react";
import { API_URL } from "../../lib/api";

const ENDPOINTS: { method: string; path: string; auth: string; desc: string }[] = [
  { method: "GET", path: "/health", auth: "—", desc: "Service health + Meta Earth reachability (no /api/v1 prefix)." },
  { method: "GET", path: "/metaearth/status", auth: "—", desc: "Live Meta Earth chain status: height, hash, node info." },
  { method: "GET", path: "/metaearth/block/{height}", auth: "—", desc: "Proxied live Meta Earth block (502 if ME is down, never faked)." },
  { method: "POST", path: "/auth/nonce", auth: "—", desc: "Request an EIP-191 sign-in nonce for a wallet address." },
  { method: "POST", path: "/auth/verify", auth: "—", desc: "Verify the signed nonce; returns a Bearer JWT." },
  { method: "GET", path: "/auth/me", auth: "Bearer", desc: "Current authenticated user." },
  { method: "POST", path: "/agents", auth: "Bearer", desc: "Register an agent." },
  { method: "GET", path: "/agents?status=&search=&limit=50", auth: "—", desc: "List agents." },
  { method: "GET", path: "/agents/{id}", auth: "—", desc: "Get one agent." },
  { method: "PATCH", path: "/agents/{id}", auth: "Bearer (owner)", desc: "Update an agent." },
  { method: "POST", path: "/agents/{id}/verify-ownership", auth: "—", desc: "Verify the agent wallet signed the challenge." },
  { method: "POST", path: "/agents/{id}/activities", auth: "Bearer or X-API-Key", desc: "Log an activity (hash-chained, risk rules run)." },
  { method: "GET", path: "/agents/{id}/activities", auth: "—", desc: "Activities for one agent." },
  { method: "GET", path: "/activities?agent_id=&severity=&limit=", auth: "—", desc: "List activities." },
  { method: "POST", path: "/activities/{id}/anchor", auth: "Bearer", desc: "Anchor an activity to the live Meta Earth block (checkpoint)." },
  { method: "GET", path: "/activities/{id}/verify", auth: "—", desc: "Recompute and verify the hash chain." },
  { method: "GET", path: "/agents/{id}/reputation", auth: "—", desc: "Reputation record for an agent." },
  { method: "POST", path: "/agents/{id}/reputation/recompute", auth: "Bearer", desc: "Recompute a reputation score." },
  { method: "GET", path: "/approvals?status=", auth: "—", desc: "List approvals." },
  { method: "POST", path: "/approvals", auth: "Bearer", desc: "Create an approval request." },
  { method: "POST", path: "/approvals/{id}/vote", auth: "Bearer (owner)", desc: "Vote approve/reject on an approval." },
  { method: "GET", path: "/risk/alerts?agent_id=", auth: "—", desc: "List risk alerts." },
  { method: "POST", path: "/risk/alerts/{id}/acknowledge", auth: "Bearer", desc: "Acknowledge an alert." },
  { method: "GET", path: "/analytics/overview", auth: "—", desc: "Dashboard aggregates." },
  { method: "GET", path: "/verify/{agent_id}", auth: "— (public)", desc: "Public verification profile for an agent." },
  { method: "GET", path: "/blockchain/transactions?limit=", auth: "—", desc: "Anchors list + live ME block checkpoint." },
  { method: "POST", path: "/api-keys", auth: "Bearer", desc: "Create an API key (full key shown once)." },
  { method: "GET", path: "/api-keys", auth: "Bearer", desc: "List API keys." },
  { method: "DELETE", path: "/api-keys/{id}", auth: "Bearer", desc: "Revoke an API key." },
];

const CURL_EXAMPLES: { title: string; cmd: string }[] = [
  {
    title: "Get live Meta Earth status",
    cmd: `curl ${API_URL}/metaearth/status`,
  },
  {
    title: "List agents",
    cmd: `curl "${API_URL}/agents?limit=10"`,
  },
  {
    title: "Log an activity with an API key",
    cmd: `curl -X POST ${API_URL}/agents/<AGENT_ID>/activities \\
  -H "X-API-Key: <YOUR_API_KEY>" \\
  -H "Content-Type: application/json" \\
  -d '{"action_type": "execute_trade", "description": "Swapped 120 MEC", "severity": "info", "requires_approval": false, "payload": {"amount": 120}}'`,
  },
  {
    title: "Anchor an activity to Meta Earth",
    cmd: `curl -X POST ${API_URL}/activities/<ACTIVITY_ID>/anchor \\
  -H "Authorization: Bearer <JWT>"`,
  },
  {
    title: "Verify an activity hash chain",
    cmd: `curl ${API_URL}/activities/<ACTIVITY_ID>/verify`,
  },
  {
    title: "Public verification (no auth)",
    cmd: `curl ${API_URL}/verify/<AGENT_ID>`,
  },
];

export default function ApiDocsPage() {
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied(null);
    }
  }

  return (
    <div>
      <h1>Developer API</h1>
      <p className="page-sub">Base URL: <code>{API_URL}</code> · Interactive Swagger docs at <code>{API_URL.replace("/api/v1", "")}/docs</code> when the backend is running. All responses are JSON; errors are <code>{`{ "detail": "…" }`}</code>.</p>

      <div className="card mb">
        <h2>Authentication</h2>
        <p className="muted">Two mechanisms, no passwords, no private keys ever sent to the server:</p>
        <ul className="muted">
          <li><strong>Bearer JWT</strong> — <code>POST /auth/nonce</code> then sign the returned message with your wallet (EIP-191) and <code>POST /auth/verify</code>. Send <code>Authorization: Bearer &lt;token&gt;</code>.</li>
          <li><strong>X-API-Key</strong> — create a key in Settings; send <code>X-API-Key: &lt;key&gt;</code>. Intended for server-side activity ingest.</li>
        </ul>
      </div>

      <div className="card mb">
        <h2>Endpoints</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr></thead>
            <tbody>
              {ENDPOINTS.map((e) => (
                <tr key={`${e.method} ${e.path}`}>
                  <td><span className={`method method-${e.method}`}>{e.method}</span></td>
                  <td><code className="endpoint">{e.path}</code></td>
                  <td className="muted small">{e.auth}</td>
                  <td>{e.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <h2>Copyable curl examples</h2>
      {CURL_EXAMPLES.map((ex) => (
        <div className="card mb" key={ex.title}>
          <div className="row gap" style={{ justifyContent: "space-between" }}>
            <h3>{ex.title}</h3>
            <button className="btn btn-small" onClick={() => copy(ex.cmd, ex.title)}>{copied === ex.title ? "Copied ✓" : "Copy"}</button>
          </div>
          <pre className="code">{ex.cmd}</pre>
        </div>
      ))}
    </div>
  );
}
