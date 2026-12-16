"use client";
import { useCallback, useEffect, useState } from "react";
import { api, type Agent, type Approval } from "../../lib/api";
import { getDemoApprovals } from "../../lib/demo";
import { ApprovalCard } from "../../components/ApprovalCard";

export default function ApprovalsPage() {
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("pending");
  const [agents, setAgents] = useState<Agent[]>([]);
  const [form, setForm] = useState({ agent_id: "", title: "", description: "" });
  const [formMsg, setFormMsg] = useState("");
  useEffect(() => { api.listAgents({ limit: 50 }).then(setAgents).catch(() => setAgents([])); }, []);
  async function createApproval() {
    setFormMsg("");
    if (!form.agent_id || !form.title.trim()) { setFormMsg("Agent and title are required."); return; }
    try {
      await api.createApproval({ agent_id: form.agent_id, title: form.title.trim(), description: form.description.trim() });
      setForm({ agent_id: "", title: "", description: "" });
      setFormMsg("Approval request created.");
      await load();
    } catch (e) { setFormMsg(e instanceof Error ? e.message : "Failed to create approval."); }
  }

  const load = useCallback(async () => {
    try {
      const list = await api.listApprovals(filter === "all" ? undefined : filter);
      setApprovals(list);
      setOffline(false);
    } catch {
      setOffline(true);
      const demo = getDemoApprovals();
      setApprovals(filter === "all" ? demo : demo.filter((a) => a.status === filter));
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div>
      <h1>Pending approvals</h1>
      <p className="page-sub">Sensitive agent actions need multi-owner approval. Votes are cast with a wallet signature and recorded against the voter&apos;s wallet — the threshold must be met before the action executes.</p>
      {offline ? <div className="banner"><strong>Backend offline — demo data.</strong> Voting is disabled.</div> : null}
      <div className="card">
        <h2>Request approval</h2>
        <div className="filter-bar">
          <select aria-label="Agent" value={form.agent_id} onChange={(e) => setForm({ ...form, agent_id: e.target.value })}>
            <option value="">Select agent…</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name} (threshold {a.approval_threshold})</option>)}
          </select>
          <input aria-label="Title" placeholder="Title (e.g. transfer_funds)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <input aria-label="Description" placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <button className="btn btn-primary btn-small" disabled={offline} onClick={createApproval}>Submit for approval</button>
        </div>
        {formMsg ? <p className="muted small">{formMsg}</p> : null}
      </div>
      <div className="filter-bar">
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="expired">Expired</option>
          <option value="all">All</option>
        </select>
        <button className="btn btn-small" onClick={load}>Refresh</button>
      </div>
      {loading ? <p className="muted">Loading approvals…</p> : approvals.length === 0 ? (
        <p className="muted">No {filter === "all" ? "" : filter} approvals.</p>
      ) : (
        approvals.map((a) => <ApprovalCard key={a.id} approval={a} onVoted={load} />)
      )}
    </div>
  );
}
