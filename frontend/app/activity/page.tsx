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
