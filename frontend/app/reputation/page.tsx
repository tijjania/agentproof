"use client";
import { useEffect, useState } from "react";
import { api, type Agent } from "../../lib/api";
import { getDemoAgents } from "../../lib/demo";
import { ScoreBar, RiskBadge, StatusBadge } from "../../components/ui";
import Link from "next/link";

export default function ReputationPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const list = await api.listAgents({ limit: 50 });
        setAgents([...list].sort((a, b) => b.reputation_score - a.reputation_score));
      } catch {
        setOffline(true);
        setAgents([...getDemoAgents()].sort((a, b) => b.reputation_score - a.reputation_score));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div>
      <h1>Agent reputation</h1>
      <p className="page-sub">Leaderboard sorted by reputation score. Formula: start 50; +1 per verified action (cap +20); +2 per granted approval; −5 per flagged/critical action; −10 per rejected approval; −15 if suspended; clamped 0–100.</p>
      {offline ? <div className="banner"><strong>Backend offline — demo data.</strong></div> : null}
      <div className="card">
        {loading ? <p className="muted">Loading…</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>#</th><th>Agent</th><th>Category</th><th>Score</th><th>Risk</th><th>Status</th><th>Threshold</th></tr></thead>
              <tbody>
                {agents.map((a, i) => (
                  <tr key={a.id}>
                    <td>{i + 1}</td>
                    <td><Link href={`/agents/${a.id}`}>{a.name}</Link></td>
                    <td className="muted">{a.category}</td>
                    <td><ScoreBar score={a.reputation_score} /></td>
                    <td><RiskBadge level={a.risk_level} /></td>
                    <td><StatusBadge status={a.status} /></td>
                    <td>{a.approval_threshold}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
