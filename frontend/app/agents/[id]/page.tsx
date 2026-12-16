"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api, formatDateTime, shortAddr, shortHash, toAgentOrNull, type Activity, type Agent, type Reputation } from "../../../lib/api";
import {
  EVM_ANCHOR_LABELS,
  evmAnchorDescription,
  evmAnchorErrorMessage,
  evmAnchorState,
  type EvmAnchor,
} from "../../../lib/evm-anchor";
import { useConnectedWallet } from "../../../lib/client-state";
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
  const [evmBusy, setEvmBusy] = useState<string | null>(null);
  const [evmAnchors, setEvmAnchors] = useState<Record<string, EvmAnchor>>({});
  // Read wallet state through a hydration-safe external-store subscription.
  const connectedWallet = useConnectedWallet();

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
        // Restore persisted EVM anchor state so refresh shows real status.
        const restored: Record<string, EvmAnchor> = {};
        await Promise.all(acts.map(async (act) => {
          try { const rec = await api.getEvmAnchor(act.id); if (rec) restored[act.id] = rec; } catch { /* endpoint may predate deploy */ }
        }));
        if (!cancelled) setEvmAnchors(restored);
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

  async function anchorEvm(activityId: string) {
    setEvmBusy(activityId); setNote("");
    try {
      const result = await api.anchorActivityEvm(activityId);
      setEvmAnchors((prev) => ({ ...prev, [activityId]: result }));
      const state = evmAnchorState(result);
      setNote(
        state === "confirmed"
          ? `EVM anchored on Meta Earth Testnet (chain ${result.chain_id}), tx ${shortHash(result.tx_hash ?? "")}, block ${result.block_number ?? "—"}.`
          : `EVM anchor state: ${EVM_ANCHOR_LABELS[state]}. ${evmAnchorDescription(state)}`
      );
    } catch (e) {
      setNote(evmAnchorErrorMessage(e));
    } finally {
      setEvmBusy(null);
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
            {agent.status === "suspended" ? (
              <button className="btn btn-small" disabled={busy || offline} onClick={async () => { try { setAgent(await api.updateAgent(agent.id, { status: "active" } as Partial<Agent>)); setNote("Agent reactivated."); } catch (e) { setNote(e instanceof Error ? e.message : "Failed."); } }}>Reactivate agent</button>
            ) : (
              <button className="btn btn-small" disabled={busy || offline} onClick={async () => { try { setAgent(await api.updateAgent(agent.id, { status: "suspended" } as Partial<Agent>)); setNote("Agent suspended."); } catch (e) { setNote(e instanceof Error ? e.message : "Failed."); } }}>Suspend agent</button>
            )}
            <label className="muted small">Approval threshold{" "}
              <input type="number" min={1} max={10} defaultValue={agent.approval_threshold} style={{ width: 56 }}
                onBlur={async (e) => { const v = Number(e.target.value); if (v !== agent.approval_threshold) { try { setAgent(await api.updateAgent(agent.id, { approval_threshold: v } as Partial<Agent>)); setNote("Threshold updated."); } catch (err) { setNote(err instanceof Error ? err.message : "Failed."); } } }} />
            </label>
          </div>
          <p className="muted small mt">Verify ownership: the agent wallet signs an EIP-191 challenge; the backend checks the signature against the registered agent wallet. Connected wallet: {connectedWallet ? shortAddr(connectedWallet) : "none"}.</p>
        </div>
      </div>

      <div className="card mt">
        <h2>Activities ({activities.length})</h2>
        <ActivityTable activities={activities} agents={[agent]} showAgent={false} />
        <h3 className="mt">Hub checkpoint (Meta Earth Hub, mechain_400-1)</h3>
        <p className="muted small">Checkpointing fetches the live Meta Earth Hub latest block and stores it (block height + hash) next to the record hash. This is not an EVM transaction and no tx hash is claimed for it.</p>
        <div className="row gap">
          {activities.filter((a) => a.status !== "anchored").slice(0, 5).map((a) => (
            <button key={a.id} className="btn btn-teal btn-small" disabled={offline || anchorBusy === a.id} onClick={() => anchor(a.id)}>
              {anchorBusy === a.id ? "Anchoring…" : `Anchor ${a.action_type}`}
            </button>
          ))}
          {activities.filter((a) => a.status !== "anchored").length === 0 ? <span className="muted small">All activities are checkpointed.</span> : null}
        </div>
        <h3 className="mt">EVM anchor (Meta Earth EVM Testnet, chain ID 400)</h3>
        <p className="muted small">
          Broadcasts a real ActivityAnchor transaction through the backend signer.
          States: Not Anchored, Pending, Confirmed, Failed, Verification Error.
          A transaction hash is shown only when a real broadcast exists. No explorer
          link is shown because no official EVM explorer URL has been verified;
          verification is RPC-based. State is restored from the backend
          record on reload; re-clicking safely recovers an existing anchor
          instead of broadcasting a duplicate.
        </p>
        <div className="row gap">
          {activities.slice(0, 5).map((a) => {
            const record = evmAnchors[a.id];
            const state = evmAnchorState(record);
            return (
              <span key={a.id} className="row gap" style={{ alignItems: "center" }}>
                <button
                  className="btn btn-small"
                  disabled={
                    offline ||
                    evmBusy === a.id ||
                    state === "confirmed" ||
                    a.status === "pending_approval" ||
                    a.status === "rejected"
                  }
                  onClick={() => anchorEvm(a.id)}
                  aria-label={`EVM anchor ${a.action_type}`}
                >
                  {evmBusy === a.id ? "Anchoring…" : `EVM anchor ${a.action_type}`}
                </button>
                <span className={`badge status-${state === "confirmed" ? "anchored" : state === "pending" ? "pending" : state === "not_anchored" ? "logged" : "rejected"}`}>
                  {EVM_ANCHOR_LABELS[state]}
                </span>
                {state === "confirmed" && record?.tx_hash ? (
                  <span className="muted small">
                    tx <code title={record.tx_hash}>{shortHash(record.tx_hash)}</code>
                    {" · block "}{record.block_number}
                    {" · contract "}<code title={record.contract_address}>{shortAddr(record.contract_address)}</code>
                    {" · record "}<code title={record.record_hash}>{shortHash(record.record_hash)}</code>
                    {" · prev "}<code title={record.prev_hash}>{shortHash(record.prev_hash)}</code>
                  </span>
                ) : null}
                {a.status === "pending_approval" || a.status === "rejected" ? (
                  <span className="muted small">requires approved approval first</span>
                ) : null}
              </span>
            );
          })}
          {activities.length === 0 ? <span className="muted small">No activities yet.</span> : null}
        </div>
      </div>
    </div>
  );
}
