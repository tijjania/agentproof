"use client";
import { useEffect, useState } from "react";
import { api, EXPLORER_URL, formatDateTime, formatNumber, shortHash, type Activity, type Agent, type AnalyticsOverview, type MetaEarthStatus } from "../lib/api";
import { getDemoActivities, getDemoMetaEarth, getDemoOverview } from "../lib/demo";
import { StatCard, RiskBadge } from "../components/ui";
import { ActivityTable } from "../components/ActivityTable";

export default function OverviewPage() {
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [me, setMe] = useState<MetaEarthStatus | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [ov, acts, status, ags] = await Promise.all([
          api.analyticsOverview(),
          api.listActivities({ limit: 8 }),
          api.metaearthStatus(),
          api.listAgents({ limit: 50 }),
        ]);
        if (cancelled) return;
        setOverview(ov);
        setActivities(acts);
        setMe(status);
        setAgents(ags);
      } catch {
        if (cancelled) return;
        setOffline(true);
        setOverview(getDemoOverview());
        setActivities(getDemoActivities());
        setMe(getDemoMetaEarth());
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const maxCount = Math.max(1, ...(overview?.activities_by_day.map((d) => d.count) ?? [1]));

  return (
    <div>
      <h1>Overview</h1>
      <p className="page-sub">Decentralized trust &amp; accountability for autonomous AI agents on Meta Earth.</p>
      {offline ? (
        <div className="banner"><strong>Backend offline — demo data.</strong> The API at <code>{process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1"}</code> is unreachable. Showing built-in demo data; start the backend and refresh for live data.</div>
      ) : null}
      {loading || !overview ? <p className="muted">Loading…</p> : (
        <>
          <div className="grid grid-4">
            <StatCard label="Registered agents" value={overview.total_agents} sub={`${overview.active_agents} active`} accent="#6366f1" />
            <StatCard label="Total activities" value={overview.total_activities} sub={`${overview.anchored_count} anchored on Meta Earth`} accent="#2dd4bf" />
            <StatCard label="Pending approvals" value={overview.pending_approvals} sub="Awaiting owner votes" accent="#f59e0b" />
            <StatCard label="Critical alerts" value={overview.critical_alerts} sub={`Avg reputation ${overview.avg_reputation}`} accent="#f43f5e" />
          </div>

          <div className="grid grid-2 mt">
            <div className="card">
              <h2>Activities by day (7 days)</h2>
              <div className="chart">
                {overview.activities_by_day.map((d) => (
                  <div className="chart-col" key={d.date}>
                    <span className="chart-count">{d.count}</span>
                    <div className="chart-bar" style={{ height: `${Math.max(4, (d.count / maxCount) * 100)}%` }} />
                    <span className="chart-label">{d.date.slice(5)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="card">
              <h2>Risk breakdown</h2>
              {Object.entries(overview.risk_breakdown).map(([level, count]) => (
                <div key={level} className="row gap" style={{ justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                  <RiskBadge level={level} />
                  <strong>{count} agent{count === 1 ? "" : "s"}</strong>
                </div>
              ))}
              <p className="muted small mt">Risk is computed from severity, burst activity, sensitive actions without approval, failed signature verification, and reputation below 30.</p>
            </div>
          </div>

          <div className="grid grid-2 mt">
            <div className="card">
              <h2>Network health — Meta Earth</h2>
              {me ? (
                <dl className="kv">
                  <dt>Chain</dt><dd>{me.chain_id} <span className={me.catching_up ? "health-bad" : "health-ok"}>{me.catching_up ? "catching up" : "● live"}</span></dd>
                  <dt>Latest block</dt><dd>{formatNumber(me.latest_block_height)}</dd>
                  <dt>Block hash</dt><dd><code>{shortHash(me.latest_block_hash)}</code></dd>
                  <dt>Block time</dt><dd>{formatDateTime(me.latest_block_time)}</dd>
                  <dt>Node</dt><dd>{me.node_moniker} · {me.app_version}</dd>
                  <dt>Explorer</dt><dd><a href={EXPLORER_URL} target="_blank" rel="noreferrer">{EXPLORER_URL}</a></dd>
                </dl>
              ) : <p className="muted">Meta Earth status unavailable.</p>}
            </div>
            <div className="card">
              <h2>Reputation snapshot</h2>
              {agents.slice(0, 4).map((a) => (
                <div key={a.id} className="row gap" style={{ justifyContent: "space-between", padding: "6px 0" }}>
                  <span>{a.name}</span>
                  <strong style={{ color: a.reputation_score >= 70 ? "#2dd4bf" : a.reputation_score >= 40 ? "#f59e0b" : "#f43f5e" }}>{a.reputation_score} / 100</strong>
                </div>
              ))}
              <p className="muted small">Formula: start 50; +1 per verified action (cap +20); +2 per granted approval; −5 per flagged/critical action; −10 per rejected approval; −15 if suspended; clamped 0–100.</p>
            </div>
          </div>

          <div className="card mt">
            <h2>Recent activities</h2>
            <ActivityTable activities={activities} agents={agents} />
          </div>
        </>
      )}
    </div>
  );
}
