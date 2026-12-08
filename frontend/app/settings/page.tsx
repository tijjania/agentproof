"use client";
import { useCallback, useEffect, useState } from "react";
import { api, formatDateTime, API_URL, type ApiKey } from "../../lib/api";
import { useConnectedWallet } from "../../lib/client-state";

const SCOPES = ["activities:write", "agents:read", "activities:read", "approvals:read"];

export default function SettingsPage() {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["activities:write"]);
  const [newKey, setNewKey] = useState("");
  const [note, setNote] = useState("");
  const wallet = useConnectedWallet();
  const [threshold, setThreshold] = useState(1);

  const load = useCallback(async () => {
    try {
      const list = await api.listApiKeys();
      setKeys(list);
      setOffline(false);
    } catch {
      setOffline(true);
      setKeys([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // load() performs asynchronous requests before updating component state.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function createKey(e: React.FormEvent) {
    e.preventDefault();
    setNote("");
    setNewKey("");
    try {
      const created = await api.createApiKey(name.trim() || "default", scopes);
      setNewKey(created.api_key);
      setName("");
      await load();
    } catch (err) {
      setNote(err instanceof Error ? `Failed: ${err.message}` : "Failed to create key.");
    }
  }

  async function revoke(id: string) {
    try {
      await api.revokeApiKey(id);
      await load();
    } catch (err) {
      setNote(err instanceof Error ? `Revoke failed: ${err.message}` : "Revoke failed.");
    }
  }

  function toggleScope(s: string) {
    setScopes((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  }

  return (
    <div>
      <h1>Settings</h1>
      <p className="page-sub">API keys, approval policies, and your connected wallet.</p>
      {offline ? <div className="banner"><strong>Backend offline — demo data.</strong> API key management is unavailable until the backend is reachable.</div> : null}
      {note ? <p style={{ color: "#fda4af" }}>{note}</p> : null}

      <div className="grid grid-2">
        <div className="card">
          <h2>Connected wallet</h2>
          <dl className="kv">
            <dt>Wallet</dt><dd>{wallet ? <code>{wallet}</code> : "Not connected — use Connect Wallet or Demo wallet in the top bar."}</dd>
            <dt>API base</dt><dd><code>{API_URL}</code></dd>
            <dt>Network</dt><dd>Meta Earth Testnet • mechain_400-1</dd>
          </dl>
          <p className="muted small mt">Authentication is EIP-191: the wallet signs a one-time nonce; the backend verifies the signature and issues a JWT. Private keys never leave your wallet and are never stored by AgentProof.</p>
        </div>

        <div className="card">
          <h2>Default approval policy</h2>
          <p className="muted small">New agents registered from this dashboard default to this approval threshold. Existing agents keep their own threshold (change it on the agent page).</p>
          <label>Default approval threshold
            <input type="number" min={1} max={10} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
          </label>
          <p className="muted small mt">Sensitive actions (<code>transfer_funds</code>, <code>delete_data</code>, <code>external_payment</code>, <code>grant_access</code>) always require approval, and <code>critical</code> severity always creates an approval + a critical alert, regardless of threshold.</p>
        </div>
      </div>

      <div className="card mt">
        <h2>API keys</h2>
        <p className="muted small">Keys are used as <code>X-API-Key</code> for activity ingest. Only the key hash is stored; the full key is shown once, at creation. Never share a key in chat, screenshots, or client-side code.</p>
        {newKey ? (
          <div className="banner" style={{ background: "#064e3b", borderColor: "#065f46", color: "#a7f3d0" }}>
            <strong>Your new API key (shown once — copy it now):</strong><br /><code style={{ overflowWrap: "anywhere" }}>{newKey}</code>
          </div>
        ) : null}
        <form className="form" onSubmit={createKey}>
          <div className="form-row">
            <label>Key name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. production-ingest" /></label>
            <div>
              <div className="muted small" style={{ marginBottom: 6 }}>Scopes</div>
              <div className="row gap">
                {SCOPES.map((s) => (
                  <label key={s} className="row gap" style={{ flexDirection: "row", fontSize: "0.85rem" }}>
                    <input type="checkbox" style={{ width: "auto" }} checked={scopes.includes(s)} onChange={() => toggleScope(s)} /> {s}
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div><button className="btn btn-primary" type="submit" disabled={offline}>Create API key</button></div>
        </form>
        <div className="mt">
          {loading ? <p className="muted">Loading keys…</p> : keys.length === 0 ? (
            <p className="muted">No API keys yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Name</th><th>Prefix</th><th>Scopes</th><th>Created</th><th>Last used</th><th></th></tr></thead>
                <tbody>
                  {keys.map((k) => (
                    <tr key={k.id}>
                      <td>{k.name}</td>
                      <td><code>{k.key_prefix}…</code></td>
                      <td className="muted small">{k.scopes.join(", ")}</td>
                      <td className="muted small">{formatDateTime(k.created_at)}</td>
                      <td className="muted small">{k.last_used_at ? formatDateTime(k.last_used_at) : "never"}</td>
                      <td><button className="btn btn-danger btn-small" onClick={() => revoke(k.id)}>Revoke</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
