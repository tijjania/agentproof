"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api, shortAddr, shortHash, type PublicVerification } from "../../../lib/api";
import { demoAgentById, demoActivities, demoReputations } from "../../../lib/demo";
import { ReputationGauge, RiskBadge, StatusBadge } from "../../../components/ui";
import Link from "next/link";

export default function VerifyPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [data, setData] = useState<PublicVerification | null>(null);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const v = await api.verifyPublic(id);
        setData(v);
      } catch (e) {
        const demo = demoAgentById(id);
        if (demo) {
          setOffline(true);
          setData({
            agent: demo,
            reputation: demoReputations[id] ?? { agent_id: id, score: demo.reputation_score, verified_actions: 0, flagged_actions: 0, approvals_granted: 0, approvals_denied: 0, last_computed: demo.created_at },
            recent_activities: demoActivities.filter((a) => a.agent_id === id),
          });
        } else {
          setNotFound(true);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  if (loading) return <p className="muted">Verifying agent…</p>;
  if (notFound || !data) return (
    <div>
      <h1>Agent not found</h1>
      <p className="muted">No public verification record exists for agent <code>{id}</code>. <Link href="/agents">Browse registered agents</Link></p>
    </div>
  );

  const { agent, reputation, recent_activities } = data;
  const anchored = recent_activities.filter((a) => a.status === "anchored");

  return (
    <div>
      <p className="muted small">Public verification — no login required. Share this page to prove an agent&apos;s identity and standing.</p>
      <h1>{agent.name} {agent.verified_at ? "✓ Verified" : ""}</h1>
      <p className="page-sub">{agent.description}</p>
      {offline ? <div className="banner"><strong>Backend offline — demo data.</strong></div> : null}
      <div className="grid grid-3">
        <div className="card" style={{ textAlign: "center" }}>
          <h2>Reputation</h2>
          <ReputationGauge score={reputation.score} />
          <div className="row gap mt" style={{ justifyContent: "center" }}>
            <RiskBadge level={agent.risk_level} />
            <StatusBadge status={agent.status} />
          </div>
        </div>
        <div className="card">
          <h2>Identity</h2>
          <dl className="kv">
            <dt>Agent wallet</dt><dd><code>{agent.agent_wallet}</code></dd>
            <dt>Owner wallet</dt><dd><code>{shortAddr(agent.owner_wallet)}</code></dd>
            <dt>Category</dt><dd>{agent.category}</dd>
            <dt>Approval threshold</dt><dd>{agent.approval_threshold}</dd>
            <dt>Verified at</dt><dd>{agent.verified_at ? new Date(agent.verified_at).toLocaleString() : "Not verified"}</dd>
            <dt>Registered</dt><dd>{new Date(agent.created_at).toLocaleString()}</dd>
          </dl>
        </div>
        <div className="card">
          <h2>Standing</h2>
          <dl className="kv">
            <dt>Verified actions</dt><dd>{reputation.verified_actions}</dd>
            <dt>Flagged actions</dt><dd>{reputation.flagged_actions}</dd>
            <dt>Approvals granted</dt><dd>{reputation.approvals_granted}</dd>
            <dt>Approvals denied</dt><dd>{reputation.approvals_denied}</dd>
            <dt>Anchored activities</dt><dd>{anchored.length} of {recent_activities.length} shown</dd>
          </dl>
        </div>
      </div>
      <div className="card mt">
        <h2>Recent anchored activities</h2>
        {anchored.length === 0 ? <p className="muted">No anchored activities to show yet.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Action</th><th>Description</th><th>Record hash</th><th>When</th></tr></thead>
              <tbody>
                {anchored.map((a) => (
                  <tr key={a.id}>
                    <td><code>{a.action_type}</code></td>
                    <td>{a.description}</td>
                    <td><code title={a.record_hash}>{shortHash(a.record_hash)}</code></td>
                    <td className="muted small">{new Date(a.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small mt">Powered by AgentProof on Meta Earth Testnet (mechain_400-1). <Link href="/">Open the dashboard</Link></p>
      </div>
    </div>
  );
}
