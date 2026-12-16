"use client";
import { useEffect, useState } from "react";
import { api, EXPLORER_URL, formatDateTime, formatNumber, shortHash, type Anchor, type EvmStatus, type MetaEarthStatus } from "../../lib/api";
import { RelativeTime } from "../../components/RelativeTime";
import { getDemoAnchors, getDemoMetaEarth } from "../../lib/demo";
import type { EvmAnchor } from "../../lib/evm-anchor";

export default function BlockchainPage() {
  const [me, setMe] = useState<MetaEarthStatus | null>(null);
  const [anchors, setAnchors] = useState<Anchor[]>([]);
  const [latestHeight, setLatestHeight] = useState<number | null>(null);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [evm, setEvm] = useState<EvmStatus | null>(null);
  const [evmTxs, setEvmTxs] = useState<EvmAnchor[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const [status, txs] = await Promise.all([api.metaearthStatus(), api.listTransactions(50)]);
        setMe(status);
        setAnchors(txs.anchors);
        setLatestHeight(txs.latest_block_height);
        try {
          const [st, et] = await Promise.all([api.evmStatus(), api.listEvmTransactions(50)]);
          setEvm(st); setEvmTxs(et.evm_anchors);
        } catch { setEvm(null); }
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
            <h2>Meta Earth EVM Testnet (chain ID 400) — smart-contract anchoring</h2>
            <p className="muted small">Separate from Hub checkpoints above. A Hub checkpoint is never an EVM transaction.</p>
            {evm ? (
              <dl className="kv">
                <dt>Deployment status</dt><dd>{evm.deployment_status}</dd>
                <dt>Chain ID</dt><dd>{evm.chain_id}{evm.rpc_chain_id !== null ? ` (RPC reports ${evm.rpc_chain_id})` : ""}</dd>
                <dt>RPC reachable</dt><dd>{evm.rpc_reachable ? "yes" : "no / not configured"}</dd>
                <dt>Latest EVM block</dt><dd>{evm.latest_block_number !== null ? formatNumber(evm.latest_block_number) : "—"}</dd>
                <dt>ActivityAnchor contract</dt><dd>{evm.activity_anchor_address ? <code>{evm.activity_anchor_address}</code> : "not deployed yet"}</dd>
                <dt>Service wallet</dt><dd>{evm.service_wallet_address ? <code>{evm.service_wallet_address}</code> : "not configured"}</dd>
                <dt>Service balance (wei)</dt><dd>{evm.service_wallet_balance_wei ?? "—"}</dd>
              </dl>
            ) : <p className="muted">EVM status unavailable (backend offline or endpoint not deployed yet). Contracts are not deployed until authorized deployment completes.</p>}
            <h3>EVM anchor transactions ({evmTxs.length})</h3>
            {evmTxs.length === 0 ? <p className="muted small">No EVM anchor transactions yet — none will be shown until a real transaction is broadcast and confirmed.</p> : (
              <div className="table-wrap"><table className="table">
                <thead><tr><th>Activity</th><th>Tx hash</th><th>Block</th><th>Contract</th><th>Status</th><th>Verified</th></tr></thead>
                <tbody>{evmTxs.map((t) => (
                  <tr key={t.id}><td><code>{t.activity_id.slice(0, 18)}…</code></td>
                  <td>{t.tx_hash ? <code title={t.tx_hash}>{shortHash(t.tx_hash)}</code> : "—"}</td>
                  <td>{t.block_number ?? "—"}</td><td><code title={t.contract_address}>{shortHash(t.contract_address)}</code></td>
                  <td>{t.status}</td><td>{t.verified ? "yes" : "no"}</td></tr>))}
                </tbody></table></div>
            )}
          </div>

          <div className="card mt">
            <h2>Hub anchors &amp; checkpoints ({anchors.length})</h2>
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
