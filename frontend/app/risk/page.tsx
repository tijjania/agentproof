"use client";
import { useEffect, useState } from "react";
import { api, timeAgo, type RiskAlert } from "../../lib/api";
import { demoAlerts, demoAgents } from "../../lib/demo";
import { RiskBadge } from "../../components/ui";

export default function RiskPage() {
  const [alerts, setAlerts] = useState<RiskAlert[]>([]);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState("");

  async function load() {
    try {
      const list = await api.listRiskAlerts();
      setAlerts(list);
      setOffline(false);
    } catch {
      setOffline(true);
      setAlerts(demoAlerts);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function acknowledge(id: string) {
    try {
      await api.acknowledgeAlert(id);
      setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)));
    } catch {
      setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)));
      setNote("Backend offline — acknowledgement recorded locally only (demo mode).");
    }
  }

  const agentName = (id: string) => demoAgents.find((a) => a.id === id)?.name ?? id;

  return (
    <div>
      <h1>Risk alerts</h1>
      <p className="page-sub">Automatic rules: critical severity, burst activity (&gt;10 actions in 60s), sensitive actions without approval, failed signature verification, and reputation below 30.</p>
      {offline ? <div className="banner"><strong>Backend offline — demo data.</strong></div> : null}
      {note ? <p className="muted small">{note}</p> : null}
      <div className="card">
        {loading ? <p className="muted">Loading alerts…</p> : alerts.length === 0 ? (
          <p className="muted">No risk alerts. All agents are within policy.</p>
        ) : alerts.map((a) => (
          <div className="alert-row" key={a.id}>
            <div>
              <div className="row gap"><RiskBadge level={a.level} /><strong>{agentName(a.agent_id)}</strong><span className="muted small">{timeAgo(a.created_at)}</span></div>
              <div className="muted small" style={{ marginTop: 4 }}>Rule: <code>{a.rule}</code></div>
              <div style={{ marginTop: 4 }}>{a.message}</div>
            </div>
            {a.acknowledged ? (
              <span className="badge risk-low">acknowledged</span>
            ) : (
              <button className="btn btn-small" onClick={() => acknowledge(a.id)}>Acknowledge</button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
