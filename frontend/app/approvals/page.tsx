"use client";
import { useCallback, useEffect, useState } from "react";
import { api, type Approval } from "../../lib/api";
import { getDemoApprovals } from "../../lib/demo";
import { ApprovalCard } from "../../components/ApprovalCard";

export default function ApprovalsPage() {
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("pending");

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

  // load() performs asynchronous requests before updating component state.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  return (
    <div>
      <h1>Pending approvals</h1>
      <p className="page-sub">Sensitive agent actions need multi-owner approval. Votes are cast with a wallet signature and recorded against the voter&apos;s wallet — the threshold must be met before the action executes.</p>
      {offline ? <div className="banner"><strong>Backend offline — demo data.</strong> Voting is disabled.</div> : null}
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
