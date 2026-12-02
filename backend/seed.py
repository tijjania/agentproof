"""Seed demo data — idempotent.

Seeds 3 demo agents (Atlas Research Agent, Nexus Trading Bot, Sentinel Monitor),
~25 activities across severities, 2 pending approvals, 1 critical alert, and
anchors checkpointed against the LIVE Meta Earth block at seed time if reachable
(status 'pending' otherwise — never a fabricated tx hash).

Usage: cd backend && python seed.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import metaearth  # noqa: E402
from app.database import SessionLocal, init_db  # noqa: E402
from app.models import Activity, Agent, Anchor, Approval  # noqa: E402
from app.routers.activities import log_activity  # noqa: E402
from app.schemas import ActivityCreate  # noqa: E402

OWNER = "0x1111111111111111111111111111111111111111"
OWNER2 = "0x2222222222222222222222222222222222222222"

AGENTS = [
    {
        "name": "Atlas Research Agent",
        "description": "Autonomous research agent that summarizes papers and web sources.",
        "agent_wallet": "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "category": "research",
        "approval_threshold": 2,
        "owners": [OWNER, OWNER2],
        "metadata": {"model": "atlas-1", "capabilities": ["summarize", "search"]},
    },
    {
        "name": "Nexus Trading Bot",
        "description": "Automated trading agent with strict spend limits and human approvals.",
        "agent_wallet": "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "category": "trading",
        "approval_threshold": 2,
        "owners": [OWNER, OWNER2],
        "metadata": {"model": "nexus-2", "max_trade_usd": 500},
    },
    {
        "name": "Sentinel Monitor",
        "description": "Infrastructure monitoring agent that watches services and raises alerts.",
        "agent_wallet": "0xcccccccccccccccccccccccccccccccccccccccc",
        "category": "monitoring",
        "approval_threshold": 1,
        "owners": [OWNER],
        "metadata": {"model": "sentinel-1", "checks": ["uptime", "latency"]},
    },
]

# (agent_index, action_type, severity, requires_approval, description)
ACTIVITIES = [
    (0, "web_search", "info", False, "Searched 12 sources on decentralized identity."),
    (0, "summarize_document", "info", False, "Summarized paper 'Trust in Multi-Agent Systems'."),
    (0, "generate_report", "info", False, "Generated weekly research digest."),
    (0, "web_search", "info", False, "Searched sources on zero-knowledge proofs."),
    (0, "summarize_document", "warning", False, "Summary flagged a contradictory claim in source 4."),
    (0, "publish_summary", "info", False, "Published summary to the team channel."),
    (0, "external_api_call", "info", False, "Fetched citations from the open archive API."),
    (0, "generate_report", "info", False, "Generated daily research digest."),
    (0, "web_search", "info", False, "Searched sources on agent reputation systems."),
    (1, "market_scan", "info", False, "Scanned 8 pairs for volatility signals."),
    (1, "place_order", "info", False, "Placed limit order within daily budget."),
    (1, "portfolio_rebalance", "warning", False, "Rebalance drifted 3.1% from target allocation."),
    (1, "market_scan", "info", False, "Scanned 8 pairs for volatility signals."),
    (1, "cancel_order", "info", False, "Cancelled stale limit order."),
    (1, "transfer_funds", "critical", True, "Requested transfer of 250 USDC to cold wallet."),
    (1, "place_order", "info", False, "Placed limit order within daily budget."),
    (1, "market_scan", "warning", False, "Unusual spread detected on one pair."),
    (2, "health_check", "info", False, "All 14 services healthy."),
    (2, "health_check", "info", False, "All 14 services healthy."),
    (2, "latency_probe", "warning", False, "p99 latency above 800ms on api-gateway."),
    (2, "health_check", "info", False, "All 14 services healthy."),
    (2, "restart_service", "info", False, "Restarted worker-3 after failed liveness probe."),
    (2, "unauthorized_access_attempt", "warning", False, "Blocked an unauthorized access attempt on the admin API."),
    (2, "health_check", "info", False, "All 14 services healthy."),
    (2, "latency_probe", "info", False, "Latency back within normal bounds."),
]


def main() -> None:
    init_db()
    db = SessionLocal()
    try:
        existing = {a.name: a for a in db.query(Agent).all()}
        agents = []
        for spec in AGENTS:
            if spec["name"] in existing:
                agents.append(existing[spec["name"]])
                print(f"agent exists, skipping: {spec['name']}")
                continue
            agent = Agent(
                name=spec["name"],
                description=spec["description"],
                owner_wallet=OWNER,
                agent_wallet=spec["agent_wallet"],
                category=spec["category"],
                status="active",
                approval_threshold=spec["approval_threshold"],
                owners=spec["owners"],
                metadata_=spec["metadata"],
            )
            db.add(agent)
            db.commit()
            db.refresh(agent)
            agents.append(agent)
            print(f"created agent: {agent.name} ({agent.id})")

        if db.query(Activity).count() == 0:
            logged = []
            for idx, action, severity, req, desc in ACTIVITIES:
                body = ActivityCreate(
                    action_type=action,
                    description=desc,
                    severity=severity,
                    requires_approval=req,
                    payload={"agent": agents[idx].name, "action": action},
                )
                act = log_activity(db, agents[idx], body, OWNER)
                logged.append(act)
            print(f"logged {len(logged)} activities")

            # Second pending approval (manual — the first comes from the
            # critical transfer_funds activity above).
            manual = Approval(
                agent_id=agents[1].id,
                activity_id=None,
                title="Approve large token transfer",
                description="Nexus Trading Bot requests approval to transfer 1,000 USDC to cold storage.",
                requested_by=OWNER,
                threshold=2,
                status="pending",
            )
            db.add(manual)
            db.commit()
            print("created manual pending approval")

            # Anchor 3 activities against the LIVE Meta Earth block if reachable.
            try:
                checkpoint = metaearth.fetch_latest_block_checkpoint()
                print(
                    f"live Meta Earth checkpoint: height={checkpoint['height']} "
                    f"hash={checkpoint['hash']}"
                )
            except metaearth.MetaEarthUnavailable:
                checkpoint = None
                print("Meta Earth unreachable — anchors left pending (no fake data)")
            for act in logged[:3]:
                anchor = Anchor(
                    activity_id=act.id,
                    record_hash=act.record_hash,
                    me_block_height=checkpoint["height"] if checkpoint else None,
                    me_block_hash=checkpoint["hash"] if checkpoint else None,
                    tx_hash=None,
                    status="checkpointed" if checkpoint else "pending",
                )
                db.add(anchor)
                if checkpoint:
                    act.status = "anchored"
            db.commit()
            print("anchored 3 activities" if checkpoint else "anchors pending")
        else:
            print("activities already seeded, skipping")
        print("seed complete (idempotent)")
    finally:
        db.close()


if __name__ == "__main__":
    main()
