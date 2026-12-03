"use client";
import { useEffect, useState } from "react";
import { api, EXPLORER_URL, formatDateTime, formatNumber, shortHash, type Anchor, type MetaEarthStatus } from "../../lib/api";
import { RelativeTime } from "../../components/RelativeTime";
import { getDemoAnchors, getDemoMetaEarth } from "../../lib/demo";

export default function BlockchainPage() {
  const [me, setMe] = useState<MetaEarthStatus | null>(null);
  const [anchors, setAnchors] = useState<Anchor[]>([]);
  const [latestHeight, setLatestHeight] = useState<number | null>(null);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [status, txs] = await Promise.all([api.metaearthStatus(), api.listTransactions(50)]);
        setMe(status);
        setAnchors(txs.anchors);
        setLatestHeight(txs.latest_block_height);
      } catch {
        setOffline(true);
        const demo = getDemoMetaEarth();
        setMe(demo);
        setAnchors(getDemoAnchors());
        setLatestHeight(demo.latest_block_height);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div>
      <h1>Blockchain — Meta Earth</h1>
      <p className="page-sub">Live network health from the Meta Earth testnet hub, plus every activity anchor AgentProof has recorded. Anchors are checkpoints against the live latest block; a transaction hash is shown only when a real broadcast exists — never invented.</p>
      {offline ? <div className="banner"><strong>Backend offline — demo data.</strong> The Meta Earth values below are the last verified snapshot (2026-12-02), not live.</div> : null}
      {loading ? <p className="muted">Loading…</p> : (
        <>
          <div className="grid grid-2">
            <div className="card">
              <h2>Network health</h2>
              {me ? (
                <dl className="kv">
                  <dt>Chain ID</dt><dd>{me.chain_id}</dd>
                  <dt>Status</dt><dd className={me.catching_up ? "health-bad" : "health-ok"}>{me.catching_up ? "Catching up" : "● Live — not catching up"}</dd>
                  <dt>Latest block</dt><dd>{formatNumber(me.latest_block_height)}</dd>
                  <dt>Block hash</dt><dd><code>{shortHash(me.latest_block_hash)}</code></dd>
                  <dt>Block time</dt><dd>{formatDateTime(me.latest_block_time)}</dd>
                  <dt>Node</dt><dd>{me.node_moniker} · {me.app_version}</dd>
                  <dt>Tendermint RPC</dt><dd><a href={me.rpc_url} target="_blank" rel="noreferrer">{me.rpc_url}</a></dd>
                  <dt>REST</dt><dd><a href={me.rest_url} target="_blank" rel="noreferrer">{me.rest_url}</a></dd>
                  <dt>Explorer</dt><dd><a href={EXPLORER_URL} target="_blank" rel="noreferrer">{EXPLORER_URL}</a></dd>
                </dl>
              ) : <p className="muted">Meta Earth unreachable.</p>}
            </div>
            <div className="card">
              <h2>How anchoring works</h2>
              <p className="muted">AgentProof is built on the Cosmos SDK Hub (Tendermint) + rollup execution architecture:</p>
              <ol className="muted" style={{ paddingLeft: 20 }}>
                <li>Every activity is hash-chained locally: <code>record_hash = SHA-256(prev_hash + payload_hash + timestamp)</code>.</li>
                <li>Anchoring fetches the live Meta Earth latest block (height + hash) and stores it as a checkpoint next to the record hash.</li>
                <li>Anchors with a real on-chain broadcast show a transaction hash linked to the explorer. Anchors without one are labelled <strong>checkpointed, not broadcast</strong> — the record is tamper-evident, but no transaction is claimed.</li>
                <li>Anyone can re-verify a record hash against the checkpointed block.</li>
              </ol>
              <p className="muted small">Faucet: <a href="https://www.mec.me/en-US/faucet" target="_blank" rel="noreferrer">mec.me faucet</a> · Docs: <a href="https://docs.mec.me/docs/getting-started-for-developers/network-details/" target="_blank" rel="noreferrer">docs.mec.me</a></p>
            </div>
          </div>

          <div className="card mt">
            <h2>Anchors &amp; transactions ({anchors.length})</h2>
            <p className="muted small">Latest checkpointed block: {latestHeight ? formatNumber(latestHeight) : "—"}</p>
            {anchors.length === 0 ? <p className="muted">No anchors yet. Anchor an activity from an agent detail page.</p> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Activity</th><th>Record hash</th><th>ME block</th><th>Block hash</th><th>Tx hash</th><th>Status</th><th>When</th></tr></thead>
                  <tbody>
                    {anchors.map((a) => (
                      <tr key={a.id}>
                        <td><code>{a.activity_id.slice(0, 18)}…</code></td>
                        <td><code title={a.record_hash}>{shortHash(a.record_hash)}</code></td>
                        <td>{a.me_block_height ? formatNumber(a.me_block_height) : "—"}</td>
                        <td><code title={a.me_block_hash ?? ""}>{a.me_block_hash ? shortHash(a.me_block_hash) : "—"}</code></td>
                        <td>
                          {a.tx_hash ? (
                            <a href={`${EXPLORER_URL}/tx/${a.tx_hash}`} target="_blank" rel="noreferrer"><code>{shortHash(a.tx_hash)}</code></a>
                          ) : (
                            <span className="muted small">— checkpointed, not broadcast</span>
                          )}
                        </td>
                        <td><span className={`badge status-${a.status === "checkpointed" ? "pending" : a.status}`}>{a.status}</span></td>
                        <td className="muted small"><RelativeTime iso={a.created_at} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
