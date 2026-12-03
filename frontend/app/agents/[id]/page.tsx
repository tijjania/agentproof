"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api, formatDateTime, getWallet, shortAddr, toAgentOrNull, type Activity, type Agent, type Reputation } from "../../../lib/api";
import { demoAgentById, getDemoActivities, getDemoReputation } from "../../../lib/demo";
import { ReputationGauge, RiskBadge, StatusBadge } from "../../../components/ui";
import { ActivityTable } from "../../../components/ActivityTable";
import Link from "next/link";

export default function AgentDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [agent, setAgent] = useState<Agent | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [reputation, setReputation] = useState<Reputation | null>(null);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [anchorBusy, setAnchorBusy] = useState<string | null>(null);
  // Connected wallet, read from localStorage in an effect — never during
  // render. The server has no localStorage (renders "none"); a client with
  // a stored wallet would render its address, a hydration mismatch.
  const [connectedWallet, setConnectedWallet] = useState<string | null>(null);

  useEffect(() => {
    setConnectedWallet(getWallet());
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [a, acts, rep] = await Promise.all([
          api.getAgent(id),
          api.listAgentActivities(id),
          api.getReputation(id),
        ]);
        if (cancelled) return;
        setAgent(a); setActivities(acts); setReputation(rep);
      } catch {
        if (cancelled) return;
        setOffline(true);
        const demo = demoAgentById(id);
        setAgent(demo ?? null);
        setActivities(getDemoActivities().filter((x) => x.agent_id === id));
        setReputation(getDemoReputation(id) ?? null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  async function verifyOwnership() {
    if (!agent) return;
    setBusy(true); setNote("");
    try {
      // The agent wallet itself must sign the EIP-191 challenge; the backend
      // recovers the signer and compares it to agent_wallet (and the caller
      // must be an owner). Signing with any other wallet can never verify.
      const message = `AgentProof ownership verification\nagent: ${agent.id}\nwallet: ${agent.agent_wallet}\nnonce: ${Date.now()}`;
      const { ethers } = await import("ethers");
      let signature: string;
      if (typeof window !== "undefined" && (window as unknown as { ethereum?: unknown }).ethereum) {
        const provider = new ethers.BrowserProvider((window as unknown as { ethereum: never }).ethereum);
        const signer = await provider.getSigner();
        const signerAddress = await signer.getAddress();
        if (signerAddress.toLowerCase() !== agent.agent_wallet.toLowerCase()) {
          setNote(`Connected wallet ${shortAddr(signerAddress)} is not the agent wallet ${shortAddr(agent.agent_wallet)}. Switch accounts to the agent wallet and try again — nothing was verified.`);
          setBusy(false);
          return;
        }
        signature = await signer.signMessage(message);
      } else {
        setNote("No injected wallet available. Connect MetaMask to verify ownership, or use the Demo wallet flow on the overview.");
        setBusy(false);
        return;
      }
      const updated = await api.verifyOwnership(agent.id, message, signature);
      // The backend returns the full updated agent on success. Never render
      // a partial response as an agent: a previous backend shape
      // ({verified, agent_id, verified_at}) crashed this page on
      // agent.owners.map(...) right after a successful signature. If the
      // payload is not a complete agent, reload the agent from the backend
      // (which has the verified state) instead of rendering partial data.
      const full = toAgentOrNull(updated);
      if (full) {
        setAgent(full);
      } else {
        const refreshed = await api.getAgent(agent.id);
        const checked = toAgentOrNull(refreshed);
        if (!checked) throw new Error("The backend confirmed verification, but the updated agent could not be loaded. Refresh the page.");
        setAgent(checked);
      }
      setNote("Ownership verified — verified_at set.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Verification failed.";
      // User rejected the signing request in their wallet, or the wallet
      // disconnected mid-flow: a clear message, not a crash, and nothing
      // was verified.
      if (/rejected|denied|ACTION_REJECTED/i.test(msg)) {
        setNote("Signature request was rejected in your wallet. Nothing was verified.");
      } else {
        setNote(`Verification failed: ${msg}`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function anchor(activityId: string) {
    setAnchorBusy(activityId); setNote("");
    try {
      const anchor = await api.anchorActivity(activityId);
      setNote(`Anchored at Meta Earth block ${anchor.me_block_height ?? "—"} (status: ${anchor.status}). No tx hash is invented — anchors are checkpoints until a real broadcast exists.`);
      const acts = await api.listAgentActivities(id);
      setActivities(acts);
    } catch (e) {
      setNote(e instanceof Error ? `Anchor failed: ${e.message}` : "Anchor failed.");
    } finally {
      setAnchorBusy(null);
    }
  }

  async function recompute() {
    if (!agent) return;
    setBusy(true);
    try {
      const rep = await api.recomputeReputation(agent.id);
      setReputation(rep);
      setAgent({ ...agent, reputation_score: rep.score });
      setNote("Reputation recomputed.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Recompute failed.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="muted">Loading agent…</p>;
  if (!agent) return <p className="muted">Agent not found. <Link href="/agents">Back to agents</Link></p>;

  return (
    <div>
      <p className="muted small"><Link href="/agents">← Agents</Link> · <Link href={`/verify/${agent.id}`}>Public verification page</Link></p>
      <h1>{agent.name}</h1>
      <p className="page-sub">{agent.description}</p>
      {offline ? <div className="banner"><strong>Backend offline — demo data.</strong> Actions below are disabled.</div> : null}
      {note ? <div className="card mb"><span>{note}</span></div> : null}

      <div className="grid grid-3">
        <div className="card" style={{ textAlign: "center" }}>
          <h2>Reputation</h2>
          <ReputationGauge score={agent.reputation_score} />
          <div className="row gap mt" style={{ justifyContent: "center" }}>
            <RiskBadge level={agent.risk_level} />
            <StatusBadge status={agent.status} />
          </div>
          <button className="btn btn-small mt" disabled={busy || offline} onClick={recompute}>Recompute score</button>
        </div>
        <div className="card">
          <h2>Identity</h2>
          <dl className="kv">
            <dt>Agent wallet</dt><dd><code>{agent.agent_wallet}</code></dd>
            <dt>Owner wallet</dt><dd><code>{shortAddr(agent.owner_wallet)}</code></dd>
            <dt>Category</dt><dd>{agent.category}</dd>
            <dt>Approval threshold</dt><dd>{agent.approval_threshold} owner(s)</dd>
            <dt>Owners</dt><dd>{(agent.owners ?? []).map((o) => <code key={o} style={{ marginRight: 6 }}>{shortAddr(o)}</code>)}</dd>
            <dt>Verified at</dt><dd>{agent.verified_at ? formatDateTime(agent.verified_at) : "Not verified"}</dd>
            <dt>Registered</dt><dd>{formatDateTime(agent.created_at)}</dd>
          </dl>
        </div>
        <div className="card">
          <h2>Reputation breakdown</h2>
          {reputation ? (
            <dl className="kv">
              <dt>Verified actions</dt><dd>{reputation.verified_actions}</dd>
              <dt>Flagged actions</dt><dd>{reputation.flagged_actions}</dd>
              <dt>Approvals granted</dt><dd>{reputation.approvals_granted}</dd>
              <dt>Approvals denied</dt><dd>{reputation.approvals_denied}</dd>
              <dt>Last computed</dt><dd>{formatDateTime(reputation.last_computed)}</dd>
            </dl>
          ) : <p className="muted">No reputation record yet.</p>}
          <div className="row gap mt">
            <button className="btn btn-primary btn-small" disabled={busy || offline} onClick={verifyOwnership}>Verify ownership</button>
          </div>
          <p className="muted small mt">Verify ownership: the agent wallet signs an EIP-191 challenge; the backend checks the signature against the registered agent wallet. Connected wallet: {connectedWallet ? shortAddr(connectedWallet) : "none"}.</p>
        </div>
      </div>

      <div className="card mt">
        <h2>Activities ({activities.length})</h2>
        <ActivityTable activities={activities} agents={[agent]} showAgent={false} />
        <h3 className="mt">Anchor to Meta Earth</h3>
        <p className="muted small">Anchoring fetches the live Meta Earth latest block and stores a checkpoint (block height + hash). A tx hash is only shown when a real broadcast exists — it is never invented.</p>
        <div className="row gap">
          {activities.filter((a) => a.status !== "anchored").slice(0, 5).map((a) => (
            <button key={a.id} className="btn btn-teal btn-small" disabled={offline || anchorBusy === a.id} onClick={() => anchor(a.id)}>
              {anchorBusy === a.id ? "Anchoring…" : `Anchor ${a.action_type}`}
            </button>
          ))}
          {activities.filter((a) => a.status !== "anchored").length === 0 ? <span className="muted small">All activities are anchored.</span> : null}
        </div>
      </div>
    </div>
  );
}
