"use client";
import { useState } from "react";
import type { Activity, Agent } from "../lib/api";
import { api, shortAddr, shortHash } from "../lib/api";
import { RelativeTime } from "./RelativeTime";
import { RiskBadge, StatusBadge } from "./ui";

export function ActivityTable({ activities, agents, showAgent = true }: { activities: Activity[]; agents?: Agent[]; showAgent?: boolean }) {
  const [verifying, setVerifying] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, boolean | null>>({});

  const agentName = (id: string) => agents?.find((a) => a.id === id)?.name ?? shortAddr(id);

  async function verify(id: string) {
    setVerifying(id);
    try {
      const r = await api.verifyActivity(id);
      setResults((prev) => ({ ...prev, [id]: r.valid }));
    } catch {
      setResults((prev) => ({ ...prev, [id]: null }));
    } finally {
      setVerifying(null);
    }
  }

  if (activities.length === 0) return <p className="muted">No activities yet.</p>;

  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {showAgent ? <th>Agent</th> : null}
            <th>Action</th>
            <th>Description</th>
            <th>Severity</th>
            <th>Status</th>
            <th>Record hash</th>
            <th>When</th>
            <th>Hash chain</th>
          </tr>
        </thead>
        <tbody>
          {activities.map((a) => (
            <tr key={a.id}>
              {showAgent ? <td>{agentName(a.agent_id)}</td> : null}
              <td><code>{a.action_type}</code></td>
              <td className="desc-cell">{a.description}</td>
              <td><RiskBadge level={a.severity === "info" ? "low" : a.severity === "warning" ? "medium" : "critical"} /></td>
              <td><StatusBadge status={a.status} /></td>
              <td><code title={a.record_hash}>{shortHash(a.record_hash)}</code></td>
              <td className="muted small"><RelativeTime iso={a.created_at} /></td>
              <td>
                <button className="btn btn-small" disabled={verifying === a.id} onClick={() => verify(a.id)}>
                  {verifying === a.id ? "Verifying…" : results[a.id] === undefined ? "Verify" : results[a.id] === true ? "✓ Valid" : results[a.id] === false ? "✗ Invalid" : "Backend offline"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
