"use client";
import { useEffect, useMemo, useState } from "react";
import { api, type Activity, type Agent } from "../../lib/api";
import { getDemoActivities, getDemoAgents } from "../../lib/demo";
import { ActivityTable } from "../../components/ActivityTable";

export default function ActivityPage() {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [severity, setSeverity] = useState("");
  const [agentId, setAgentId] = useState("");
  const [form, setForm] = useState({ agent_id: "", action_type: "", description: "", severity: "info" as "info"|"warning"|"critical", requires_approval: false, payload: "" });
  const [formError, setFormError] = useState("");
  const [formOk, setFormOk] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function createActivity() {
    setFormError(""); setFormOk("");
    let payload: Record<string, unknown> | undefined;
    if (form.payload.trim()) {
      try { payload = JSON.parse(form.payload); }
      catch { setFormError("Payload must be valid JSON."); return; }
    }
    if (!form.agent_id || !form.action_type.trim() || !form.description.trim()) {
      setFormError("Agent, action type and description are required."); return;
    }
    setSubmitting(true);
    try {
      const created = await api.logActivity(form.agent_id, {
        action_type: form.action_type.trim(), description: form.description.trim(),
        severity: form.severity, requires_approval: form.requires_approval, payload,
      });
      setActivities((prev) => [created, ...prev]);
      setFormOk(`Activity created: ${created.id} (status ${created.status}).`);
      setForm({ ...form, action_type: "", description: "", payload: "" });
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Failed to create activity. Sign in with a wallet that owns the agent.");
    } finally { setSubmitting(false); }
  }

  useEffect(() => {
    (async () => {
      try {
        const [acts, ags] = await Promise.all([api.listActivities({ limit: 100 }), api.listAgents({ limit: 50 })]);
        setActivities(acts); setAgents(ags);
      } catch {
        setOffline(true);
        setActivities(getDemoActivities());
        setAgents(getDemoAgents());
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filtered = useMemo(() => activities.filter((a) => {
    if (severity && a.severity !== severity) return false;
    if (agentId && a.agent_id !== agentId) return false;
    return true;
  }), [activities, severity, agentId]);

  return (
    <div>
      <h1>Activity history</h1>
      <p className="page-sub">Tamper-evident, hash-chained records. Each record hash is SHA-256 of the previous hash, payload hash and timestamp — verify any row on the spot.</p>
      {offline ? <div className="banner"><strong>Backend offline — demo data.</strong></div> : null}
      <div className="card">
        <h2>Create activity</h2>
        <div className="filter-bar">
          <select aria-label="Agent" value={form.agent_id} onChange={(e) => setForm({ ...form, agent_id: e.target.value })}>
            <option value="">Select agent…</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <input aria-label="Action type" placeholder="action_type (e.g. data_fetch)" value={form.action_type} onChange={(e) => setForm({ ...form, action_type: e.target.value })} />
          <select aria-label="Severity" value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as typeof form.severity })}>
            <option value="info">info</option><option value="warning">warning</option><option value="critical">critical</option>
          </select>
          <label><input type="checkbox" checked={form.requires_approval} onChange={(e) => setForm({ ...form, requires_approval: e.target.checked })} /> Requires approval</label>
        </div>
        <input aria-label="Description" placeholder="Description" style={{ width: "100%" }} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        <textarea aria-label="JSON payload" placeholder='Optional JSON payload, e.g. {"amount": 10}' style={{ width: "100%" }} value={form.payload} onChange={(e) => setForm({ ...form, payload: e.target.value })} />
        {formError ? <p className="health-bad">{formError}</p> : null}
        {formOk ? <p className="health-ok">{formOk}</p> : null}
        <button className="btn btn-primary btn-small" disabled={offline || submitting} onClick={createActivity}>Create activity</button>
      </div>
      <div className="filter-bar">
        <select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
          <option value="">All agents</option>
          {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
          <option value="">All severities</option>
          <option value="info">info</option>
          <option value="warning">warning</option>
          <option value="critical">critical</option>
        </select>
      </div>
      <div className="card">
        {loading ? <p className="muted">Loading activities…</p> : <ActivityTable activities={filtered} agents={agents} />}
      </div>
    </div>
  );
}
