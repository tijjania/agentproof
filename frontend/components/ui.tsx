import type { Agent, RiskLevel } from "../lib/api";
import { shortAddr } from "../lib/api";
import Link from "next/link";

export function StatCard({ label, value, sub, accent }: { label: string; value: string | number; sub?: string; accent?: string }) {
  return (
    <div className="stat-card" style={accent ? { borderTop: `3px solid ${accent}` } : undefined}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub ? <div className="stat-sub">{sub}</div> : null}
    </div>
  );
}

export function RiskBadge({ level }: { level: RiskLevel | string }) {
  return <span className={`badge risk-${level}`}>{level}</span>;
}

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge status-${status}`}>{status}</span>;
}

export function ReputationGauge({ score, size = 120 }: { score: number; size?: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  // A non-finite score (e.g. from a malformed API payload) must render as 0,
  // never NaN — NaN here used to accompany the post-verification crash.
  const safeScore = Number.isFinite(score) ? score : 0;
  const frac = Math.max(0, Math.min(100, safeScore)) / 100;
  const color = score >= 70 ? "#2dd4bf" : score >= 40 ? "#f59e0b" : "#f43f5e";
  return (
    <div className="gauge" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 120 120">
        <circle cx="60" cy="60" r={r} fill="none" stroke="#1e293b" strokeWidth="10" />
        <circle
          cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="10"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)}
          strokeLinecap="round" transform="rotate(-90 60 60)"
        />
        <text x="60" y="58" textAnchor="middle" fill="#f1f5f9" fontSize="26" fontWeight="700">{safeScore}</text>
        <text x="60" y="76" textAnchor="middle" fill="#94a3b8" fontSize="10">/ 100</text>
      </svg>
    </div>
  );
}

export function AgentCard({ agent }: { agent: Agent }) {
  return (
    <Link href={`/agents/${agent.id}`} className="agent-card">
      <div className="agent-card-head">
        <div>
          <div className="agent-name">{agent.name}</div>
          <div className="muted small">{agent.category}</div>
        </div>
        <StatusBadge status={agent.status} />
      </div>
      <p className="muted agent-desc">{agent.description}</p>
      <div className="agent-card-foot">
        <span>Wallet <code>{shortAddr(agent.agent_wallet)}</code></span>
        <span>Threshold {agent.approval_threshold}</span>
        <span className="score">Rep <strong>{agent.reputation_score}</strong></span>
        <RiskBadge level={agent.risk_level} />
      </div>
    </Link>
  );
}

export function ScoreBar({ score }: { score: number }) {
  const color = score >= 70 ? "#2dd4bf" : score >= 40 ? "#f59e0b" : "#f43f5e";
  return (
    <div className="score-bar">
      <div className="score-bar-fill" style={{ width: `${score}%`, background: color }} />
      <span className="score-bar-label">{score}</span>
    </div>
  );
}
