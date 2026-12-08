"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, getWallet, type Agent } from "../../lib/api";
import { getDemoAgents } from "../../lib/demo";
import { AgentCard } from "../../components/ui";

const CATEGORIES = ["trading", "moderation", "treasury", "research", "customer_support", "data", "other"];

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [formError, setFormError] = useState("");
  const [formOk, setFormOk] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({ name: "", description: "", agent_wallet: "", category: "trading", approval_threshold: 1, owners: "" });

  const load = useCallback(async () => {
    try {
      const list = await api.listAgents({ limit: 50 });
      setAgents(list);
      setOffline(false);
    } catch {
      setOffline(true);
      setAgents(getDemoAgents());
    } finally {
      setLoading(false);
    }
  }, []);

  // load() performs asynchronous requests before updating component state.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return agents.filter((a) => {
      if (statusFilter && a.status !== statusFilter) return false;
      if (q && !(a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q) || a.agent_wallet.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [agents, search, statusFilter]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    setFormOk("");
    if (!/^0x[0-9a-fA-F]{40}$/.test(form.agent_wallet.trim())) {
      setFormError("Agent wallet must be a valid 0x Ethereum address.");
      return;
    }
    const owners = form.owners.split(",").map((s) => s.trim()).filter(Boolean);
    for (const o of owners) {
      if (!/^0x[0-9a-fA-F]{40}$/.test(o)) { setFormError(`Owner address is invalid: ${o}`); return; }
    }
    const wallet = getWallet();
    if (!wallet) { setFormError("Connect a wallet (top right, or Demo wallet) before registering an agent."); return; }
    setSubmitting(true);
    try {
      const created = await api.createAgent({
        name: form.name.trim(),
        description: form.description.trim(),
        agent_wallet: form.agent_wallet.trim(),
        category: form.category,
        approval_threshold: form.approval_threshold,
        owners: owners.length ? owners : [wallet],
      });
      setFormOk(`Agent "${created.name}" registered.`);
      setForm({ name: "", description: "", agent_wallet: "", category: "trading", approval_threshold: 1, owners: "" });
      setShowForm(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <div className="row gap" style={{ justifyContent: "space-between" }}>
        <div>
          <h1>Registered agents</h1>
          <p className="page-sub">Every agent has a verifiable on-chain identity and a reputation score.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>{showForm ? "Close form" : "+ Register agent"}</button>
      </div>
      {offline ? <div className="banner"><strong>Backend offline — demo data.</strong> Registration is disabled until the backend is reachable.</div> : null}
      {formOk ? <div className="card mb" style={{ borderColor: "#065f46" }}><span className="health-ok">{formOk}</span></div> : null}

      {showForm ? (
        <form className="card form mb" onSubmit={submit}>
          <h2>Register a new agent</h2>
          <div className="form-row">
            <label>Name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Atlas Trader" /></label>
            <label>Category
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </div>
          <label>Description<textarea required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What does this agent do?" /></label>
          <div className="form-row">
            <label>Agent wallet (0x…)<input required value={form.agent_wallet} onChange={(e) => setForm({ ...form, agent_wallet: e.target.value })} placeholder="0x…" /></label>
            <label>Approval threshold
              <input type="number" min={1} max={10} value={form.approval_threshold} onChange={(e) => setForm({ ...form, approval_threshold: Number(e.target.value) })} />
            </label>
          </div>
          <label>Owner wallets (comma-separated 0x addresses; defaults to your connected wallet)
            <input value={form.owners} onChange={(e) => setForm({ ...form, owners: e.target.value })} placeholder="0x…, 0x…" />
          </label>
          {formError ? <p style={{ color: "#fda4af" }}>{formError}</p> : null}
          <div><button className="btn btn-primary" type="submit" disabled={submitting || offline}>{submitting ? "Registering…" : "Register agent"}</button></div>
        </form>
      ) : null}

      <div className="filter-bar">
        <input placeholder="Search name, description, wallet…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="active">active</option>
          <option value="pending">pending</option>
          <option value="suspended">suspended</option>
          <option value="revoked">revoked</option>
        </select>
      </div>

      {loading ? <p className="muted">Loading agents…</p> : filtered.length === 0 ? (
        <p className="muted">No agents match this filter.</p>
      ) : (
        <div className="grid grid-2">
          {filtered.map((a) => <AgentCard key={a.id} agent={a} />)}
        </div>
      )}
    </div>
  );
}
