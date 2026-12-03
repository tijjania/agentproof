"use client";
import { useState } from "react";
import type { Approval } from "../lib/api";
import { api, shortAddr } from "../lib/api";
import { RelativeTime } from "./RelativeTime";

export function ApprovalCard({ approval, onVoted }: { approval: Approval; onVoted?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const approvals = approval.votes.filter((v) => v.decision === "approve").length;
  const rejects = approval.votes.filter((v) => v.decision === "reject").length;
  const pct = Math.min(100, Math.round((approvals / Math.max(1, approval.threshold)) * 100));

  async function vote(decision: "approve" | "reject") {
    setBusy(true);
    setNote("");
    try {
      // Votes are signed by the connected wallet in production; the backend
      // records the voter's wallet from the Bearer token. A signature field
      // is accepted for on-chain auditability.
      await api.voteApproval(approval.id, decision);
      setNote(`Vote recorded: ${decision}.`);
      onVoted?.();
    } catch (e) {
      setNote(e instanceof Error ? `Vote failed: ${e.message}` : "Vote failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card approval-card">
      <div className="approval-head">
        <div>
          <h3>{approval.title}</h3>
          <div className="muted small">Requested by {shortAddr(approval.requested_by)} · <RelativeTime iso={approval.created_at} /></div>
        </div>
        <span className={`badge status-${approval.status}`}>{approval.status}</span>
      </div>
      <p className="muted">{approval.description}</p>
      <div className="threshold">
        <div className="threshold-label">
          Threshold progress: {approvals}/{approval.threshold} approvals · {rejects} rejection{rejects === 1 ? "" : "s"}
        </div>
        <div className="progress"><div className="progress-fill" style={{ width: `${pct}%` }} /></div>
      </div>
      <div className="votes">
        {approval.votes.length === 0 ? <span className="muted small">No votes yet.</span> : approval.votes.map((v, i) => (
          <span key={i} className="vote">{shortAddr(v.voter)} → {v.decision}</span>
        ))}
      </div>
      {approval.status === "pending" ? (
        <div className="row gap">
          <button className="btn btn-primary" disabled={busy} onClick={() => vote("approve")}>Approve (wallet signature)</button>
          <button className="btn btn-danger" disabled={busy} onClick={() => vote("reject")}>Reject</button>
        </div>
      ) : null}
      {note ? <p className="muted small">{note}</p> : null}
    </div>
  );
}
