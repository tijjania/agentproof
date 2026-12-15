"""AgentProof backend tests — pytest.

Run: cd backend && python -m pytest tests/ -v
Uses a throwaway SQLite DB; Meta Earth calls are mocked except one live test
that skips when the network is unreachable.
"""
import os
import sys
from pathlib import Path

import pytest
from eth_account import Account
from eth_account.messages import encode_defunct
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import metaearth, evm_anchor, config  # noqa: E402
from app.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Activity, AuditLog, EvmAnchor  # noqa: E402
from app.security import approval_vote_message  # noqa: E402

TEST_DB = Path(__file__).resolve().parent / "test_agentproof.db"
TEST_URL = f"sqlite:///{TEST_DB}"
engine = create_engine(TEST_URL, connect_args={"check_same_thread": False}, poolclass=NullPool)
TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def _override_db():
    db = TestingSession()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = _override_db

OWNER = Account.create()
OWNER2 = Account.create()
OWNER3 = Account.create()
AGENT_WALLET = Account.create()


def _auth_headers(acct):
    with TestClient(app) as client:
        r = client.post("/api/v1/auth/nonce", json={"wallet_address": acct.address})
        assert r.status_code == 200, r.text
        msg = r.json()["message"]
        sig = acct.sign_message(encode_defunct(text=msg)).signature.hex()
        r = client.post(
            "/api/v1/auth/verify",
            json={"wallet_address": acct.address, "message": msg, "signature": sig},
        )
        assert r.status_code == 200, r.text
        return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def client():
    engine.dispose()
    if TEST_DB.exists():
        TEST_DB.unlink()
    Base.metadata.create_all(bind=engine)
    with TestClient(app) as c:
        yield c
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if TEST_DB.exists():
        TEST_DB.unlink()


@pytest.fixture(scope="module")
def owner_headers():
    return _auth_headers(OWNER)


@pytest.fixture(scope="module")
def agent_id(client, owner_headers):
    r = client.post(
        "/api/v1/agents",
        json={
            "name": "Test Agent",
            "description": "pytest agent",
            "agent_wallet": AGENT_WALLET.address,
            "category": "test",
            "approval_threshold": 1,
            "owners": [OWNER.address, OWNER2.address],
        },
        headers=owner_headers,
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert "metaearth" in body


def test_metaearth_status_mocked(client, monkeypatch):
    monkeypatch.setattr(
        metaearth,
        "fetch_status",
        lambda: {
            "chain_id": "mechain_400-1",
            "latest_block_height": 5639000,
            "latest_block_hash": "ABCDEF",
            "latest_block_time": "2026-12-02T21:40:00Z",
            "catching_up": False,
            "node_moniker": "node2",
            "app_version": "me-hub v2.0.18",
            "rpc_url": "https://beta-hub-26657.explorer-testnet.me",
            "rest_url": "https://beta-hub-1317.explorer-testnet.me",
            "explorer_url": "https://www.explorer-testnet.me",
        },
    )
    r = client.get("/api/v1/metaearth/status")
    assert r.status_code == 200
    assert r.json()["chain_id"] == "mechain_400-1"
    assert r.json()["latest_block_height"] == 5639000


def test_metaearth_status_live():
    """Real network check — skips when Meta Earth is unreachable."""
    try:
        s = metaearth.fetch_status(force=True)
    except metaearth.MetaEarthUnavailable:
        pytest.skip("Meta Earth testnet unreachable")
    assert s["chain_id"] == "mechain_400-1"
    assert s["latest_block_height"] > 5_000_000


def test_auth_nonce_and_verify_roundtrip(client):
    acct = Account.create()
    r = client.post("/api/v1/auth/nonce", json={"wallet_address": acct.address})
    assert r.status_code == 200
    msg = r.json()["message"]
    sig = acct.sign_message(encode_defunct(text=msg)).signature.hex()
    r = client.post(
        "/api/v1/auth/verify",
        json={"wallet_address": acct.address, "message": msg, "signature": sig},
    )
    assert r.status_code == 200
    assert r.json()["token_type"] == "bearer"
    # Replaying the same nonce must fail.
    r = client.post(
        "/api/v1/auth/verify",
        json={"wallet_address": acct.address, "message": msg, "signature": sig},
    )
    assert r.status_code == 401


def test_auth_bad_signature_rejected(client):
    acct = Account.create()
    other = Account.create()
    r = client.post("/api/v1/auth/nonce", json={"wallet_address": acct.address})
    msg = r.json()["message"]
    sig = other.sign_message(encode_defunct(text=msg)).signature.hex()
    r = client.post(
        "/api/v1/auth/verify",
        json={"wallet_address": acct.address, "message": msg, "signature": sig},
    )
    assert r.status_code == 401


def test_create_and_list_agents(client, owner_headers, agent_id):
    r = client.get("/api/v1/agents", headers=owner_headers)
    assert r.status_code == 200
    assert any(a["id"] == agent_id for a in r.json())
    r = client.get(f"/api/v1/agents/{agent_id}")
    assert r.status_code == 200
    assert r.json()["name"] == "Test Agent"
    assert r.json()["reputation_score"] == 50.0


def test_patch_agent_owner_only(client, owner_headers, agent_id):
    r = client.patch(
        f"/api/v1/agents/{agent_id}",
        json={"description": "updated by owner"},
        headers=owner_headers,
    )
    assert r.status_code == 200
    assert r.json()["description"] == "updated by owner"
    stranger = _auth_headers(Account.create())
    r = client.patch(
        f"/api/v1/agents/{agent_id}",
        json={"description": "hacked"},
        headers=stranger,
    )
    assert r.status_code == 403


def test_log_activity_hash_chain_and_verify(client, owner_headers, agent_id):
    r = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "web_search",
            "description": "first action",
            "severity": "info",
            "payload": {"query": "hello"},
        },
        headers=owner_headers,
    )
    assert r.status_code == 201, r.text
    first = r.json()
    assert first["prev_hash"] == "0" * 64
    r = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "summarize_document",
            "description": "second action",
            "severity": "info",
            "payload": {"doc": "x"},
        },
        headers=owner_headers,
    )
    second = r.json()
    assert second["prev_hash"] == first["record_hash"]
    r = client.get(f"/api/v1/activities/{first['id']}/verify")
    assert r.status_code == 200
    assert r.json()["valid"] is True
    assert r.json()["record_hash"] == first["record_hash"]


def test_anchor_checkpoint_honest(client, owner_headers, agent_id, monkeypatch):
    monkeypatch.setattr(
        metaearth,
        "fetch_latest_block_checkpoint",
        lambda: {
            "height": 5639999,
            "hash": "DEADBEEF==",
            "time": "2026-12-02T21:45:00Z",
            "chain_id": "mechain_400-1",
        },
    )
    r = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={"action_type": "publish_summary", "description": "to anchor",
              "severity": "info", "payload": {}},
        headers=owner_headers,
    )
    act_id = r.json()["id"]
    r = client.post(f"/api/v1/activities/{act_id}/anchor", headers=owner_headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "checkpointed"
    assert body["me_block_height"] == 5639999
    assert body["me_block_hash"] == "DEADBEEF=="
    assert body["tx_hash"] is None  # honest: no broadcast happened

    # Repeating the request must return the existing checkpoint.
    repeated = client.post(
        f"/api/v1/activities/{act_id}/anchor",
        headers=owner_headers,
    )
    assert repeated.status_code == 200, repeated.text
    assert repeated.json()["id"] == body["id"]
    assert repeated.json()["status"] == "checkpointed"


def test_approval_vote_reaching_threshold_approves_activity(
    client, owner_headers, agent_id
):
    r = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "transfer_funds",
            "description": "needs approval",
            "severity": "warning",
            "requires_approval": True,
            "payload": {"amount": 10},
        },
        headers=owner_headers,
    )
    assert r.status_code == 201, r.text
    act = r.json()
    assert act["status"] == "pending_approval"
    r = client.get("/api/v1/approvals?status=pending")
    approvals = [a for a in r.json() if a["activity_id"] == act["id"]]
    assert len(approvals) == 1
    ap = approvals[0]
    message = approval_vote_message(ap["id"], agent_id, "approve", OWNER.address)
    signature = _sign(OWNER, message)
    r = client.post(
        f"/api/v1/approvals/{ap['id']}/vote",
        json={"decision": "approve", "signature": signature},
        headers=owner_headers,
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "approved"
    r = client.get(f"/api/v1/agents/{agent_id}/activities")
    updated = [a for a in r.json() if a["id"] == act["id"]][0]
    assert updated["status"] == "approved"


def test_reputation_recompute(client, owner_headers, agent_id):
    r = client.post(
        f"/api/v1/agents/{agent_id}/reputation/recompute", headers=owner_headers
    )
    assert r.status_code == 200, r.text
    body = r.json()
    # 50 + verified actions (capped 20) + 2 per granted approval
    assert body["score"] >= 50
    assert body["verified_actions"] >= 2
    assert body["approvals_granted"] >= 1


def test_critical_activity_creates_critical_alert(client, owner_headers, agent_id):
    r = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "unauthorized_access_attempt",
            "description": "critical test",
            "severity": "critical",
            "payload": {},
        },
        headers=owner_headers,
    )
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "pending_approval"
    r = client.get(f"/api/v1/risk/alerts?agent_id={agent_id}")
    assert r.status_code == 200
    assert any(a["level"] == "critical" for a in r.json())


def test_public_verify_no_auth(client, agent_id):
    r = client.get(f"/api/v1/verify/{agent_id}")
    assert r.status_code == 200
    assert r.json()["agent"]["id"] == agent_id
    assert "reputation_score" in r.json()


def test_api_key_ingest(client, owner_headers, agent_id):
    r = client.post(
        "/api/v1/api-keys",
        json={"name": "ingest-test", "scopes": ["activities:write"]},
        headers=owner_headers,
    )
    assert r.status_code == 201, r.text
    key = r.json()["api_key"]
    assert key.startswith("ap_")
    # Ingest with the API key and no bearer token.
    r = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={"action_type": "health_check", "description": "via api key",
              "severity": "info", "payload": {}},
        headers={"X-API-Key": key},
    )
    assert r.status_code == 201, r.text
    # Bad key rejected.
    r = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={"action_type": "health_check", "description": "bad key",
              "severity": "info", "payload": {}},
        headers={"X-API-Key": "ap_boguskey123"},
    )
    assert r.status_code == 401


def _verify_message(agent_id):
    return (
        f"AgentProof ownership verification\nagent: {agent_id}\n"
        f"wallet: {AGENT_WALLET.address}\nnonce: 1700000000000"
    )


def _sign(acct, message):
    return acct.sign_message(encode_defunct(text=message)).signature.hex()


def test_verify_ownership_success_returns_full_agent(client, owner_headers, agent_id):
    """Regression: success must return the complete AgentOut, not a partial
    {"verified", "agent_id", "verified_at"} dict. The frontend renders the
    response as an agent; the partial shape crashed the page on
    agent.owners.map(...) right after a successful signature."""
    message = _verify_message(agent_id)
    r = client.post(
        f"/api/v1/agents/{agent_id}/verify-ownership",
        json={"message": message, "signature": _sign(AGENT_WALLET, message)},
        headers=owner_headers,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert "verified" not in body
    for field in ("id", "name", "description", "owner_wallet", "agent_wallet",
                  "category", "status", "reputation_score", "risk_level",
                  "approval_threshold", "owners", "created_at", "verified_at"):
        assert field in body, f"missing agent field: {field}"
    assert body["id"] == agent_id
    assert isinstance(body["owners"], list) and len(body["owners"]) >= 1
    assert isinstance(body["reputation_score"], (int, float))
    assert body["verified_at"] is not None
    assert body["status"] == "active"
    r = client.get(f"/api/v1/agents/{agent_id}")
    assert r.json()["verified_at"] == body["verified_at"]


def test_verify_ownership_invalid_signature_rejected(client, owner_headers, agent_id):
    message = _verify_message(agent_id)
    other = Account.create()
    r = client.post(
        f"/api/v1/agents/{agent_id}/verify-ownership",
        json={"message": message, "signature": _sign(other, message)},
        headers=owner_headers,
    )
    assert r.status_code == 401, r.text
    assert "signature does not match" in r.json()["detail"]
    r = client.get(f"/api/v1/risk/alerts?agent_id={agent_id}")
    assert any(a["rule"] == "failed_signature_verify" for a in r.json())


def test_verify_ownership_owner_signing_rejected(client, owner_headers, agent_id):
    """The owner wallet is not the agent wallet: recovery must not match."""
    message = _verify_message(agent_id)
    r = client.post(
        f"/api/v1/agents/{agent_id}/verify-ownership",
        json={"message": message, "signature": _sign(OWNER, message)},
        headers=owner_headers,
    )
    assert r.status_code == 401, r.text


def test_verify_ownership_non_owner_forbidden(client, owner_headers, agent_id):
    stranger_headers = _auth_headers(Account.create())
    message = _verify_message(agent_id)
    r = client.post(
        f"/api/v1/agents/{agent_id}/verify-ownership",
        json={"message": message, "signature": _sign(AGENT_WALLET, message)},
        headers=stranger_headers,
    )
    assert r.status_code == 403, r.text


def test_verify_ownership_unknown_agent_and_missing_auth(client, owner_headers, agent_id):
    message = _verify_message(agent_id)
    r = client.post(
        "/api/v1/agents/00000000-0000-0000-0000-000000000000/verify-ownership",
        json={"message": message, "signature": _sign(AGENT_WALLET, message)},
        headers=owner_headers,
    )
    assert r.status_code == 404, r.text
    r = client.post(
        f"/api/v1/agents/{agent_id}/verify-ownership",
        json={"message": message, "signature": _sign(AGENT_WALLET, message)},
    )
    assert r.status_code == 401, r.text


def test_verify_ownership_malformed_signature_rejected(client, owner_headers, agent_id):
    r = client.post(
        f"/api/v1/agents/{agent_id}/verify-ownership",
        json={"message": _verify_message(agent_id), "signature": "0xdeadbeef"},
        headers=owner_headers,
    )
    assert r.status_code == 401, r.text


def test_analytics_overview(client, agent_id):
    r = client.get("/api/v1/analytics/overview")
    assert r.status_code == 200
    body = r.json()
    assert body["total_agents"] >= 1
    assert body["total_activities"] >= 1
    assert len(body["activities_by_day"]) == 7
    assert "risk_breakdown" in body


def test_multi_owner_approval_requires_two_distinct_signed_votes(
    client, owner_headers, agent_id
):
    """A 2-of-2 approval stays pending after one owner and resolves after both."""
    secondary_headers = _auth_headers(OWNER2)
    agent_wallet = Account.create()
    created = client.post(
        "/api/v1/agents",
        json={
            "name": "Two-owner approval test agent",
            "description": "Isolated integration test for 2-of-2 governance",
            "agent_wallet": agent_wallet.address,
            "category": "test",
            "approval_threshold": 2,
            "owners": [OWNER2.address],
        },
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    two_owner_agent_id = created.json()["id"]
    assert created.json()["approval_threshold"] == 2
    assert len({w.lower() for w in created.json()["owners"]}) == 2

    activity_response = client.post(
        f"/api/v1/agents/{two_owner_agent_id}/activities",
        json={
            "action_type": "two_owner_governance_test",
            "description": "Controlled 2-of-2 approval test",
            "severity": "warning",
            "requires_approval": True,
            "payload": {"test": "2-of-2"},
        },
        headers=owner_headers,
    )
    assert activity_response.status_code == 201, activity_response.text
    activity = activity_response.json()
    assert activity["status"] == "pending_approval"

    listed = client.get("/api/v1/approvals?status=pending")
    assert listed.status_code == 200, listed.text
    matches = [a for a in listed.json() if a["activity_id"] == activity["id"]]
    assert len(matches) == 1
    approval = matches[0]
    assert approval["threshold"] == 2

    # A forged signature for the first owner must be rejected without a vote.
    owner_message = approval_vote_message(
        approval["id"], two_owner_agent_id, "approve", OWNER.address
    )
    impostor_signature = _sign(Account.create(), owner_message)
    forged = client.post(
        f"/api/v1/approvals/{approval['id']}/vote",
        json={"decision": "approve", "signature": impostor_signature},
        headers=owner_headers,
    )
    assert forged.status_code == 401, forged.text

    first_signature = _sign(OWNER, owner_message)
    first_vote = client.post(
        f"/api/v1/approvals/{approval['id']}/vote",
        json={"decision": "approve", "signature": first_signature},
        headers=owner_headers,
    )
    assert first_vote.status_code == 200, first_vote.text
    assert first_vote.json()["status"] == "pending"
    assert len(first_vote.json()["votes"]) == 1

    second_message = approval_vote_message(
        approval["id"], two_owner_agent_id, "approve", OWNER2.address
    )
    second_signature = _sign(OWNER2, second_message)
    second_vote = client.post(
        f"/api/v1/approvals/{approval['id']}/vote",
        json={"decision": "approve", "signature": second_signature},
        headers=secondary_headers,
    )
    assert second_vote.status_code == 200, second_vote.text
    assert second_vote.json()["status"] == "approved"
    assert len(second_vote.json()["votes"]) == 2

    updated = client.get(f"/api/v1/agents/{two_owner_agent_id}/activities")
    assert updated.status_code == 200, updated.text
    matching_activity = [a for a in updated.json() if a["id"] == activity["id"]]
    assert len(matching_activity) == 1
    assert matching_activity[0]["status"] == "approved"

def test_approval_rejects_when_threshold_becomes_unreachable(client, owner_headers):
    """One rejection makes a 2-of-2 approval impossible, so it must resolve."""
    secondary_headers = _auth_headers(OWNER2)
    created = client.post(
        "/api/v1/agents",
        json={
            "name": "Two-owner rejection test",
            "description": "Tests early rejection when quorum becomes impossible",
            "agent_wallet": Account.create().address,
            "category": "test",
            "approval_threshold": 2,
            "owners": [OWNER2.address],
        },
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    agent_id = created.json()["id"]

    activity_response = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "two_owner_rejection_test",
            "description": "A single rejection makes 2-of-2 approval impossible.",
            "severity": "warning",
            "requires_approval": True,
            "payload": {"test": "2-of-2 rejection"},
        },
        headers=owner_headers,
    )
    assert activity_response.status_code == 201, activity_response.text
    activity = activity_response.json()

    listed = client.get("/api/v1/approvals?status=pending")
    matches = [a for a in listed.json() if a["activity_id"] == activity["id"]]
    assert len(matches) == 1
    approval = matches[0]
    assert approval["threshold"] == 2

    message = approval_vote_message(
        approval["id"], agent_id, "reject", OWNER.address
    )
    rejected = client.post(
        f"/api/v1/approvals/{approval['id']}/vote",
        json={"decision": "reject", "signature": _sign(OWNER, message)},
        headers=owner_headers,
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["status"] == "rejected"
    assert len(rejected.json()["votes"]) == 1

    updated = client.get(f"/api/v1/agents/{agent_id}/activities")
    matching = [a for a in updated.json() if a["id"] == activity["id"]]
    assert len(matching) == 1
    assert matching[0]["status"] == "rejected"

    second_message = approval_vote_message(
        approval["id"], agent_id, "approve", OWNER2.address
    )
    late_vote = client.post(
        f"/api/v1/approvals/{approval['id']}/vote",
        json={"decision": "approve", "signature": _sign(OWNER2, second_message)},
        headers=secondary_headers,
    )
    assert late_vote.status_code == 409, late_vote.text


def test_two_of_three_keeps_pending_while_quorum_is_possible(client, owner_headers):
    """A 2-of-3 approval remains possible after one rejection and one approval."""
    secondary_headers = _auth_headers(OWNER2)
    third_headers = _auth_headers(OWNER3)
    created = client.post(
        "/api/v1/agents",
        json={
            "name": "Three-owner quorum test",
            "description": "Tests quorum math with three distinct owners",
            "agent_wallet": Account.create().address,
            "category": "test",
            "approval_threshold": 2,
            "owners": [OWNER2.address, OWNER3.address],
        },
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    agent_id = created.json()["id"]
    assert len({w.lower() for w in created.json()["owners"]}) == 3

    activity_response = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "three_owner_quorum_test",
            "description": "Tests that one rejection does not prematurely reject 2-of-3.",
            "severity": "warning",
            "requires_approval": True,
            "payload": {"test": "2-of-3 quorum"},
        },
        headers=owner_headers,
    )
    assert activity_response.status_code == 201, activity_response.text
    activity = activity_response.json()

    listed = client.get("/api/v1/approvals?status=pending")
    matches = [a for a in listed.json() if a["activity_id"] == activity["id"]]
    assert len(matches) == 1
    approval = matches[0]
    assert approval["threshold"] == 2

    first_message = approval_vote_message(
        approval["id"], agent_id, "reject", OWNER.address
    )
    first_signature = _sign(OWNER, first_message)
    first_vote = client.post(
        f"/api/v1/approvals/{approval['id']}/vote",
        json={"decision": "reject", "signature": first_signature},
        headers=owner_headers,
    )
    assert first_vote.status_code == 200, first_vote.text
    assert first_vote.json()["status"] == "pending"
    assert len(first_vote.json()["votes"]) == 1

    duplicate_vote = client.post(
        f"/api/v1/approvals/{approval['id']}/vote",
        json={"decision": "reject", "signature": first_signature},
        headers=owner_headers,
    )
    assert duplicate_vote.status_code == 409, duplicate_vote.text

    second_message = approval_vote_message(
        approval["id"], agent_id, "approve", OWNER2.address
    )
    second_vote = client.post(
        f"/api/v1/approvals/{approval['id']}/vote",
        json={"decision": "approve", "signature": _sign(OWNER2, second_message)},
        headers=secondary_headers,
    )
    assert second_vote.status_code == 200, second_vote.text
    assert second_vote.json()["status"] == "pending"

    third_message = approval_vote_message(
        approval["id"], agent_id, "approve", OWNER3.address
    )
    third_vote = client.post(
        f"/api/v1/approvals/{approval['id']}/vote",
        json={"decision": "approve", "signature": _sign(OWNER3, third_message)},
        headers=third_headers,
    )
    assert third_vote.status_code == 200, third_vote.text
    assert third_vote.json()["status"] == "approved"
    assert len(third_vote.json()["votes"]) == 3

    updated = client.get(f"/api/v1/agents/{agent_id}/activities")
    matching = [a for a in updated.json() if a["id"] == activity["id"]]
    assert len(matching) == 1
    assert matching[0]["status"] == "approved"


def test_stranger_cannot_create_activity(client, agent_id):
    stranger_headers = _auth_headers(Account.create())
    response = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "unauthorized_action",
            "description": "must be rejected",
            "severity": "info",
            "payload": {},
        },
        headers=stranger_headers,
    )
    assert response.status_code == 403


def test_stranger_cannot_anchor_activity(
    client, owner_headers, agent_id, monkeypatch
):
    monkeypatch.setattr(
        metaearth,
        "fetch_latest_block_checkpoint",
        lambda: {
            "height": 5640000,
            "hash": "TESTBLOCK",
            "time": "2026-12-09T00:00:00Z",
            "chain_id": "mechain_400-1",
        },
    )
    created = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "owner_action",
            "description": "owner-created activity",
            "severity": "info",
            "payload": {},
        },
        headers=owner_headers,
    )
    assert created.status_code == 201

    stranger_headers = _auth_headers(Account.create())
    response = client.post(
        f"/api/v1/activities/{created.json()['id']}/anchor",
        headers=stranger_headers,
    )
    assert response.status_code == 403


def test_pending_approval_activity_cannot_be_anchored(
    client, owner_headers, agent_id
):
    created = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "sensitive_action",
            "description": "requires approval",
            "severity": "warning",
            "requires_approval": True,
            "payload": {},
        },
        headers=owner_headers,
    )
    assert created.status_code == 201
    assert created.json()["status"] == "pending_approval"

    response = client.post(
        f"/api/v1/activities/{created.json()['id']}/anchor",
        headers=owner_headers,
    )
    assert response.status_code == 409


def test_evm_anchor_success_and_idempotency(
    client, owner_headers, agent_id, monkeypatch
):
    """A successful EVM anchor is persisted and never broadcast twice."""
    monkeypatch.setattr(config, "ME_EVM_RPC_URL", "https://mock.invalid")
    monkeypatch.setattr(config, "ME_EVM_PRIVATE_KEY", "mock-private-key")
    monkeypatch.setattr(
        config,
        "ME_EVM_ACTIVITY_ANCHOR_ADDRESS",
        "0x1111111111111111111111111111111111111111",
    )
    monkeypatch.setattr(config, "ME_EVM_CHAIN_ID", 400)

    created = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "evm_anchor_test",
            "description": "mock EVM anchor",
            "severity": "info",
            "payload": {"test": True},
        },
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    activity = created.json()

    tx_hash = "0x" + "a" * 64
    calls = []

    def fake_broadcast(
        agent_uuid,
        record_hash,
        prev_hash,
        on_broadcast=None,
        on_prepared=None,
    ):
        calls.append(agent_uuid)
        if on_prepared:
            on_prepared(tx_hash, 7, "0x1234")
        if on_broadcast:
            on_broadcast(tx_hash)
        return {
            "agent_id_bytes32": "0x" + "1" * 64,
            "record_hash": record_hash.removeprefix("0x"),
            "prev_hash": prev_hash.removeprefix("0x"),
            "chain_id": 400,
            "contract_address": "0x1111111111111111111111111111111111111111",
            "tx_hash": tx_hash,
            "block_number": 12345,
            "block_hash": "0x" + "b" * 64,
            "status": "confirmed",
            "verified": True,
        }

    monkeypatch.setattr(
        evm_anchor, "broadcast_activity_anchor", fake_broadcast
    )

    url = f"/api/v1/activities/{activity['id']}/anchor/evm"

    first = client.post(url, headers=owner_headers)
    assert first.status_code == 200, first.text
    assert first.json()["status"] == "confirmed"
    assert first.json()["verified"] is True
    assert first.json()["tx_hash"] == tx_hash
    assert first.json()["block_number"] == 12345
    assert len(calls) == 1

    repeated = client.post(url, headers=owner_headers)
    assert repeated.status_code == 200, repeated.text
    assert repeated.json()["id"] == first.json()["id"]
    assert len(calls) == 1


def test_evm_anchor_non_owner_forbidden(client, owner_headers, agent_id):
    created = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "evm_owner_test",
            "description": "owner authorization test",
            "severity": "info",
            "payload": {},
        },
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text

    stranger_headers = _auth_headers(Account.create())
    response = client.post(
        f"/api/v1/activities/{created.json()['id']}/anchor/evm",
        headers=stranger_headers,
    )
    assert response.status_code == 403, response.text


def test_evm_anchor_pending_approval_rejected(
    client, owner_headers, agent_id
):
    created = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "evm_approval_test",
            "description": "approval must happen first",
            "severity": "warning",
            "requires_approval": True,
            "payload": {},
        },
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    assert created.json()["status"] == "pending_approval"

    response = client.post(
        f"/api/v1/activities/{created.json()['id']}/anchor/evm",
        headers=owner_headers,
    )
    assert response.status_code == 409, response.text


def test_evm_anchor_recovery_success_without_rebroadcast(
    client, owner_headers, agent_id, monkeypatch
):
    monkeypatch.setattr(config, "ME_EVM_RPC_URL", "https://mock.invalid")
    monkeypatch.setattr(config, "ME_EVM_PRIVATE_KEY", "mock-private-key")
    monkeypatch.setattr(
        config, "ME_EVM_ACTIVITY_ANCHOR_ADDRESS",
        "0x1111111111111111111111111111111111111111",
    )
    monkeypatch.setattr(config, "ME_EVM_CHAIN_ID", 400)

    created = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "evm_recovery_test",
            "description": "recover previously broadcast transaction",
            "severity": "info",
            "payload": {"recovery": True},
        },
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    activity = created.json()
    tx_hash = "0x" + "c" * 64

    db = TestingSession()
    try:
        db.add(EvmAnchor(
            activity_id=activity["id"],
            agent_id=agent_id,
            agent_id_bytes32="0x" + "1" * 64,
            record_hash=activity["record_hash"].removeprefix("0x"),
            prev_hash=activity["prev_hash"].removeprefix("0x"),
            chain_id=400,
            contract_address="0x1111111111111111111111111111111111111111",
            tx_hash=tx_hash,
            status="broadcast",
            verified=False,
        ))
        db.commit()
    finally:
        db.close()

    recovered = []

    def fake_confirm(agent_uuid, record_hash, prev_hash, supplied_tx_hash):
        recovered.append((agent_uuid, record_hash, prev_hash, supplied_tx_hash))
        return {
            "agent_id_bytes32": "0x" + "1" * 64,
            "record_hash": record_hash.removeprefix("0x"),
            "prev_hash": prev_hash.removeprefix("0x"),
            "chain_id": 400,
            "contract_address": "0x1111111111111111111111111111111111111111",
            "tx_hash": tx_hash,
            "block_number": 123,
            "block_hash": "0x" + "b" * 64,
            "status": "confirmed",
            "verified": True,
        }

    def no_rebroadcast(*args, **kwargs):
        raise AssertionError("Recovery must never broadcast a second transaction")

    monkeypatch.setattr(evm_anchor, "confirm_activity_anchor", fake_confirm)
    monkeypatch.setattr(evm_anchor, "broadcast_activity_anchor", no_rebroadcast)

    response = client.post(
        f"/api/v1/activities/{activity['id']}/anchor/evm",
        headers=owner_headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "confirmed"
    assert response.json()["verified"] is True
    assert response.json()["tx_hash"] == tx_hash
    assert len(recovered) == 1

    db = TestingSession()
    try:
        stored_activity = db.get(Activity, activity["id"])
        assert stored_activity.status == "anchored"

        audit_entry = (
            db.query(AuditLog)
            .filter(
                AuditLog.resource == f"activity:{activity['id']}",
                AuditLog.action == "activity.evm_anchor.recovered",
            )
            .first()
        )
        assert audit_entry is not None
        assert audit_entry.details["tx_hash"] == tx_hash
        assert audit_entry.details["verified"] is True
    finally:
        db.close()
    assert recovered[0][3] == tx_hash


def test_evm_anchor_recovery_failure_does_not_rebroadcast(
    client, owner_headers, agent_id, monkeypatch
):
    monkeypatch.setattr(config, "ME_EVM_RPC_URL", "https://mock.invalid")
    monkeypatch.setattr(config, "ME_EVM_PRIVATE_KEY", "mock-private-key")
    monkeypatch.setattr(
        config, "ME_EVM_ACTIVITY_ANCHOR_ADDRESS",
        "0x1111111111111111111111111111111111111111",
    )
    monkeypatch.setattr(config, "ME_EVM_CHAIN_ID", 400)

    created = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "evm_recovery_failure_test",
            "description": "reject invalid recovery",
            "severity": "info",
            "payload": {"recovery": False},
        },
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    activity = created.json()
    tx_hash = "0x" + "d" * 64

    db = TestingSession()
    try:
        db.add(EvmAnchor(
            activity_id=activity["id"],
            agent_id=agent_id,
            agent_id_bytes32="0x" + "1" * 64,
            record_hash=activity["record_hash"].removeprefix("0x"),
            prev_hash=activity["prev_hash"].removeprefix("0x"),
            chain_id=400,
            contract_address="0x1111111111111111111111111111111111111111",
            tx_hash=tx_hash,
            status="broadcast",
            verified=False,
        ))
        db.commit()
    finally:
        db.close()

    def failed_recovery(*args, **kwargs):
        raise evm_anchor.EvmAnchorError("Transaction sender is not authorized")

    def no_rebroadcast(*args, **kwargs):
        raise AssertionError("Failed recovery must not trigger another broadcast")

    monkeypatch.setattr(evm_anchor, "confirm_activity_anchor", failed_recovery)
    monkeypatch.setattr(evm_anchor, "broadcast_activity_anchor", no_rebroadcast)

    response = client.post(
        f"/api/v1/activities/{activity['id']}/anchor/evm",
        headers=owner_headers,
    )

    assert response.status_code == 503, response.text
    assert "not authorized" in response.json()["detail"]


def test_local_hardhat_evm_api_integration(
    client, owner_headers, monkeypatch
):
    """Real FastAPI -> SQLite -> Hardhat contract integration."""
    import json
    import re

    if os.environ.get("RUN_LOCAL_EVM_INTEGRATION") != "1":
        pytest.skip("Set RUN_LOCAL_EVM_INTEGRATION=1 to run")

    root = Path(__file__).resolve().parents[2]
    deployment_path = root / "contracts" / "deployments" / "localhost.json"
    hardhat_config_path = root / "contracts" / "hardhat.config.js"

    assert deployment_path.exists(), "Local contract deployment file missing"
    assert hardhat_config_path.exists(), "Hardhat config file missing"

    deployment = json.loads(deployment_path.read_text())
    contract_address = deployment["contracts"]["ActivityAnchor"]
    chain_id = int(deployment["chainId"])

    config_text = hardhat_config_path.read_text()
    keys = re.findall(r'"(0x[a-fA-F0-9]{64})"', config_text)
    assert keys, "Local Hardhat development key not found in config"

    monkeypatch.setattr(config, "ME_EVM_RPC_URL", "http://127.0.0.1:8545")
    monkeypatch.setattr(config, "ME_EVM_CHAIN_ID", chain_id)
    monkeypatch.setattr(
        config, "ME_EVM_ACTIVITY_ANCHOR_ADDRESS", contract_address
    )
    monkeypatch.setattr(config, "ME_EVM_PRIVATE_KEY", keys[0])

    assert int(evm_anchor._rpc("eth_chainId", []), 16) == chain_id
    assert evm_anchor._rpc("eth_getCode", [contract_address, "latest"]) != "0x"

    agent_wallet = Account.create()
    created_agent = client.post(
        "/api/v1/agents",
        json={
            "name": "Local EVM Integration Agent",
            "description": "Real local Hardhat integration test",
            "agent_wallet": agent_wallet.address,
            "category": "integration-test",
            "approval_threshold": 1,
            "owners": [OWNER.address, OWNER2.address],
        },
        headers=owner_headers,
    )
    assert created_agent.status_code == 201, created_agent.text
    agent_id = created_agent.json()["id"]

    created_activity = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "local_evm_integration",
            "description": "Verify real local EVM anchoring",
            "severity": "info",
            "payload": {"integration": True},
        },
        headers=owner_headers,
    )
    assert created_activity.status_code == 201, created_activity.text
    activity_id = created_activity.json()["id"]

    anchored = client.post(
        f"/api/v1/activities/{activity_id}/anchor/evm",
        headers=owner_headers,
    )
    assert anchored.status_code == 200, anchored.text
    result = anchored.json()

    assert result["status"] == "confirmed"
    assert result["verified"] is True
    assert result["tx_hash"].startswith("0x")
    assert len(result["tx_hash"]) == 66
    assert result["block_number"] > 0

    receipt = evm_anchor._rpc(
        "eth_getTransactionReceipt", [result["tx_hash"]]
    )
    assert receipt is not None
    assert int(receipt["status"], 16) == 1
    assert receipt["to"].lower() == contract_address.lower()

    repeated = client.post(
        f"/api/v1/activities/{activity_id}/anchor/evm",
        headers=owner_headers,
    )
    assert repeated.status_code == 200, repeated.text
    assert repeated.json()["tx_hash"] == result["tx_hash"]

    # Sequential anchoring: a second activity anchors on top of the first.
    second_activity = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "local_evm_integration_2",
            "description": "Second sequential anchor",
            "severity": "info",
            "payload": {"integration": 2},
        },
        headers=owner_headers,
    )
    assert second_activity.status_code == 201, second_activity.text
    second_id = second_activity.json()["id"]
    assert second_activity.json()["prev_hash"] == created_activity.json()[
        "record_hash"
    ]

    second_anchor = client.post(
        f"/api/v1/activities/{second_id}/anchor/evm",
        headers=owner_headers,
    )
    assert second_anchor.status_code == 200, second_anchor.text
    assert second_anchor.json()["status"] == "confirmed"
    assert second_anchor.json()["tx_hash"] != result["tx_hash"]

    # On-chain head is now the second record.
    from eth_utils import keccak as _keccak

    head = evm_anchor._get_last_anchor(_keccak(text=agent_id))
    assert head.hex() == second_activity.json()["record_hash"]

    # Real recovery: roll the row back to "prepared" (as after a crash
    # post-broadcast) and confirm the exact saved transaction is
    # recovered without sending a new one.
    signer_address = evm_anchor._get_anchorer()
    nonce_before = int(
        evm_anchor._rpc(
            "eth_getTransactionCount", [signer_address, "latest"]
        ),
        16,
    )
    db = TestingSession()
    try:
        row = db.query(EvmAnchor).filter(
            EvmAnchor.activity_id == second_id
        ).one()
        assert row.signed_raw_transaction
        row.status = "prepared"
        row.verified = False
        row.block_number = None
        row.block_hash = None
        db.commit()
    finally:
        db.close()

    recovered = client.post(
        f"/api/v1/activities/{second_id}/anchor/evm",
        headers=owner_headers,
    )
    assert recovered.status_code == 200, recovered.text
    assert recovered.json()["status"] == "confirmed"
    assert recovered.json()["verified"] is True
    assert recovered.json()["tx_hash"] == second_anchor.json()["tx_hash"]

    nonce_after = int(
        evm_anchor._rpc(
            "eth_getTransactionCount", [signer_address, "latest"]
        ),
        16,
    )
    assert nonce_after == nonce_before

def test_evm_anchor_anchored_activity_without_approval_is_rejected(
    client, owner_headers, agent_id
):
    created = client.post(
        f"/api/v1/agents/{agent_id}/activities",
        json={
            "action_type": "approval_bypass_test",
            "description": "Must not bypass approval",
            "severity": "warning",
            "requires_approval": True,
            "payload": {"test": "approval-bypass"},
        },
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    activity_id = created.json()["id"]

    db = TestingSession()
    try:
        activity = db.get(Activity, activity_id)
        assert activity is not None
        activity.status = "anchored"
        db.commit()
    finally:
        db.close()

    response = client.post(
        f"/api/v1/activities/{activity_id}/anchor/evm",
        headers=owner_headers,
    )

    assert response.status_code == 409
    assert "approved approval record" in response.json()["detail"]


# --- Phase 4 hardening: retry, ordering, DB failures, concurrency ---

def _phase4_agent_with_activities(client, owner_headers, count=1):
    agent_wallet = Account.create()
    created = client.post(
        "/api/v1/agents",
        json={
            "name": "Phase4 Agent",
            "description": "phase4 hardening",
            "agent_wallet": agent_wallet.address,
            "category": "test",
            "approval_threshold": 1,
            "owners": [OWNER.address],
        },
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    agent_id = created.json()["id"]
    activities = []
    for i in range(count):
        r = client.post(
            f"/api/v1/agents/{agent_id}/activities",
            json={
                "action_type": f"phase4_{i}",
                "description": f"phase4 activity {i}",
                "severity": "info",
                "payload": {"i": i},
            },
            headers=owner_headers,
        )
        assert r.status_code == 201, r.text
        activities.append(r.json())
    return agent_id, activities


def _phase4_configure_evm(monkeypatch):
    monkeypatch.setattr(config, "ME_EVM_RPC_URL", "https://mock.invalid")
    monkeypatch.setattr(config, "ME_EVM_PRIVATE_KEY", "mock-private-key")
    monkeypatch.setattr(
        config, "ME_EVM_ACTIVITY_ANCHOR_ADDRESS",
        "0x1111111111111111111111111111111111111111",
    )
    monkeypatch.setattr(config, "ME_EVM_CHAIN_ID", 400)


def _phase4_result(record_hash, prev_hash, tx_hash):
    return {
        "agent_id_bytes32": "0x" + "1" * 64,
        "record_hash": record_hash.removeprefix("0x"),
        "prev_hash": prev_hash.removeprefix("0x"),
        "chain_id": 400,
        "contract_address": "0x1111111111111111111111111111111111111111",
        "tx_hash": tx_hash,
        "block_number": 777,
        "block_hash": "0x" + "b" * 64,
        "status": "confirmed",
        "verified": True,
    }


def test_evm_anchor_retry_after_pre_broadcast_failure(
    client, owner_headers, monkeypatch
):
    """A failure before the signed tx is persisted must not brick retry."""
    _phase4_configure_evm(monkeypatch)
    agent_id, (activity,) = _phase4_agent_with_activities(
        client, owner_headers
    )
    tx_hash = "0x" + "e" * 64
    attempts = {"n": 0}

    def flaky_broadcast(agent_uuid, record_hash, prev_hash,
                        on_broadcast=None, on_prepared=None):
        attempts["n"] += 1
        if attempts["n"] == 1:
            raise evm_anchor.EvmAnchorError(
                "On-chain chain head does not match"
            )
        on_prepared(tx_hash, 3, "0xdeadbeefcafe")
        return _phase4_result(record_hash, prev_hash, tx_hash)

    monkeypatch.setattr(
        evm_anchor, "broadcast_activity_anchor", flaky_broadcast
    )
    url = f"/api/v1/activities/{activity['id']}/anchor/evm"

    first = client.post(url, headers=owner_headers)
    assert first.status_code == 503, first.text

    db = TestingSession()
    try:
        row = db.query(EvmAnchor).filter(
            EvmAnchor.activity_id == activity["id"]
        ).one()
        assert row.status == "failed"
        assert row.tx_hash is None
        assert row.signed_raw_transaction is None
        first_row_id = row.id
    finally:
        db.close()

    second = client.post(url, headers=owner_headers)
    assert second.status_code == 200, second.text
    assert second.json()["status"] == "confirmed"
    assert second.json()["id"] == first_row_id
    # Raw signed transaction must never appear in API responses.
    assert "signed_raw_transaction" not in second.text
    assert "deadbeefcafe" not in second.text


def test_evm_anchor_out_of_order_then_sequential(
    client, owner_headers, monkeypatch
):
    """Anchoring #2 before #1 fails safely; after #1, #2 succeeds."""
    _phase4_configure_evm(monkeypatch)
    agent_id, activities = _phase4_agent_with_activities(
        client, owner_headers, count=2
    )
    first_act, second_act = activities
    head = {"hash": first_act["prev_hash"].removeprefix("0x")}
    anchored_order = []

    def ordered_broadcast(agent_uuid, record_hash, prev_hash,
                          on_broadcast=None, on_prepared=None):
        if prev_hash.removeprefix("0x") != head["hash"]:
            raise evm_anchor.EvmAnchorError(
                "On-chain chain head does not match this activity's "
                "previous hash. Anchor earlier activities first."
            )
        tx_hash = "0x" + record_hash.removeprefix("0x")[:64]
        on_prepared(tx_hash, len(anchored_order), "0x1234")
        head["hash"] = record_hash.removeprefix("0x")
        anchored_order.append(record_hash)
        return _phase4_result(record_hash, prev_hash, tx_hash)

    monkeypatch.setattr(
        evm_anchor, "broadcast_activity_anchor", ordered_broadcast
    )

    url2 = f"/api/v1/activities/{second_act['id']}/anchor/evm"
    url1 = f"/api/v1/activities/{first_act['id']}/anchor/evm"

    early = client.post(url2, headers=owner_headers)
    assert early.status_code == 503, early.text

    r1 = client.post(url1, headers=owner_headers)
    assert r1.status_code == 200, r1.text

    r2 = client.post(url2, headers=owner_headers)
    assert r2.status_code == 200, r2.text
    assert r2.json()["status"] == "confirmed"
    assert anchored_order == [
        first_act["record_hash"], second_act["record_hash"]
    ]


def test_evm_anchor_signed_without_hash_record_is_blocked(
    client, owner_headers, monkeypatch
):
    _phase4_configure_evm(monkeypatch)
    agent_id, (activity,) = _phase4_agent_with_activities(
        client, owner_headers
    )
    db = TestingSession()
    try:
        db.add(EvmAnchor(
            activity_id=activity["id"], agent_id=agent_id,
            agent_id_bytes32="0x" + "1" * 64,
            record_hash=activity["record_hash"],
            prev_hash=activity["prev_hash"],
            chain_id=400,
            contract_address="0x1111111111111111111111111111111111111111",
            tx_hash=None, nonce=5,
            signed_raw_transaction="0x1234",
            status="prepared", verified=False,
        ))
        db.commit()
    finally:
        db.close()

    def no_broadcast(*args, **kwargs):
        raise AssertionError("must not broadcast over inconsistent record")

    monkeypatch.setattr(
        evm_anchor, "broadcast_activity_anchor", no_broadcast
    )
    r = client.post(
        f"/api/v1/activities/{activity['id']}/anchor/evm",
        headers=owner_headers,
    )
    assert r.status_code == 409, r.text


def test_evm_anchor_db_failure_before_broadcast_then_retry(
    client, owner_headers, monkeypatch
):
    """If persisting the signed tx fails, nothing broadcasts; retry works."""
    from sqlalchemy.orm import Session as OrmSession

    _phase4_configure_evm(monkeypatch)
    agent_id, (activity,) = _phase4_agent_with_activities(
        client, owner_headers
    )
    tx_hash = "0x" + "f" * 64
    broadcasts = []

    def fake_broadcast(agent_uuid, record_hash, prev_hash,
                       on_broadcast=None, on_prepared=None):
        # Real code persists via on_prepared BEFORE sending; if it
        # raises, the send never happens.
        on_prepared(tx_hash, 9, "0xabcdef")
        broadcasts.append(tx_hash)
        return _phase4_result(record_hash, prev_hash, tx_hash)

    monkeypatch.setattr(
        evm_anchor, "broadcast_activity_anchor", fake_broadcast
    )

    original_commit = OrmSession.commit
    state = {"fail_prepared": True}

    def flaky_commit(self):
        if state["fail_prepared"] and any(
            isinstance(obj, EvmAnchor) and obj.signed_raw_transaction
            for obj in self.dirty
        ):
            raise RuntimeError("simulated DB failure")
        return original_commit(self)

    monkeypatch.setattr(OrmSession, "commit", flaky_commit)
    url = f"/api/v1/activities/{activity['id']}/anchor/evm"

    with TestClient(app, raise_server_exceptions=False) as raw_client:
        first = raw_client.post(url, headers=owner_headers)
    assert first.status_code == 500, first.text
    assert broadcasts == []

    db = TestingSession()
    try:
        row = db.query(EvmAnchor).filter(
            EvmAnchor.activity_id == activity["id"]
        ).one()
        assert row.tx_hash is None
        assert row.signed_raw_transaction is None
    finally:
        db.close()

    state["fail_prepared"] = False
    second = client.post(url, headers=owner_headers)
    assert second.status_code == 200, second.text
    assert second.json()["status"] == "confirmed"
    assert broadcasts == [tx_hash]


def test_evm_anchor_db_failure_after_broadcast_recovers_exact_tx(
    client, owner_headers, monkeypatch
):
    """Finalization DB failure keeps the prepared tx for exact recovery."""
    from sqlalchemy.orm import Session as OrmSession

    _phase4_configure_evm(monkeypatch)
    agent_id, (activity,) = _phase4_agent_with_activities(
        client, owner_headers
    )
    tx_hash = "0x" + "a1" * 32
    raw_tx = "0x" + "42" * 40
    broadcasts = []

    def fake_broadcast(agent_uuid, record_hash, prev_hash,
                       on_broadcast=None, on_prepared=None):
        on_prepared(tx_hash, 11, raw_tx)
        broadcasts.append(raw_tx)
        return _phase4_result(record_hash, prev_hash, tx_hash)

    monkeypatch.setattr(
        evm_anchor, "broadcast_activity_anchor", fake_broadcast
    )

    original_commit = OrmSession.commit
    state = {"fail_confirmed": True}

    def flaky_commit(self):
        if state["fail_confirmed"] and any(
            isinstance(obj, EvmAnchor) and obj.status == "confirmed"
            for obj in self.dirty
        ):
            raise RuntimeError("simulated DB failure after broadcast")
        return original_commit(self)

    monkeypatch.setattr(OrmSession, "commit", flaky_commit)
    url = f"/api/v1/activities/{activity['id']}/anchor/evm"

    with TestClient(app, raise_server_exceptions=False) as raw_client:
        first = raw_client.post(url, headers=owner_headers)
    assert first.status_code == 500, first.text
    assert broadcasts == [raw_tx]

    db = TestingSession()
    try:
        row = db.query(EvmAnchor).filter(
            EvmAnchor.activity_id == activity["id"]
        ).one()
        assert row.status == "prepared"
        assert row.tx_hash == tx_hash
        assert row.nonce == 11
        assert row.signed_raw_transaction == raw_tx
        assert row.verified is False
    finally:
        db.close()

    state["fail_confirmed"] = False
    resumed = []

    def fake_resume(agent_uuid, record_hash, prev_hash,
                    supplied_hash, nonce, supplied_raw):
        resumed.append((supplied_hash, nonce, supplied_raw))
        return _phase4_result(record_hash, prev_hash, tx_hash)

    def no_rebroadcast(*args, **kwargs):
        raise AssertionError("recovery must not create a new transaction")

    monkeypatch.setattr(
        evm_anchor, "resume_prepared_activity_anchor", fake_resume
    )
    monkeypatch.setattr(
        evm_anchor, "broadcast_activity_anchor", no_rebroadcast
    )

    second = client.post(url, headers=owner_headers)
    assert second.status_code == 200, second.text
    assert second.json()["status"] == "confirmed"
    assert resumed == [(tx_hash, 11, raw_tx)]


def test_evm_anchor_uncertain_broadcast_preserved_for_recovery(
    client, owner_headers, monkeypatch
):
    _phase4_configure_evm(monkeypatch)
    agent_id, (activity,) = _phase4_agent_with_activities(
        client, owner_headers
    )
    tx_hash = "0x" + "b2" * 32

    def uncertain_broadcast(agent_uuid, record_hash, prev_hash,
                            on_broadcast=None, on_prepared=None):
        on_prepared(tx_hash, 4, "0x9999")
        raise evm_anchor.EvmAnchorError(
            "Broadcast outcome is uncertain. The exact signed "
            "transaction remains saved; retry recovery later."
        )

    monkeypatch.setattr(
        evm_anchor, "broadcast_activity_anchor", uncertain_broadcast
    )
    url = f"/api/v1/activities/{activity['id']}/anchor/evm"

    first = client.post(url, headers=owner_headers)
    assert first.status_code == 503, first.text

    db = TestingSession()
    try:
        row = db.query(EvmAnchor).filter(
            EvmAnchor.activity_id == activity["id"]
        ).one()
        assert row.status == "prepared"
        assert row.tx_hash == tx_hash
        assert row.signed_raw_transaction == "0x9999"
        assert row.verified is False
    finally:
        db.close()


def test_concurrent_activity_creation_does_not_fork_chain(
    client, owner_headers
):
    import threading

    from app.models import Agent
    from app.routers.activities import log_activity
    from app.schemas import ActivityCreate

    agent_id, _ = _phase4_agent_with_activities(
        client, owner_headers, count=0
    )
    errors = []

    def create_one(i):
        db = TestingSession()
        try:
            agent = db.get(Agent, agent_id)
            log_activity(
                db, agent,
                ActivityCreate(
                    action_type=f"concurrent_{i}",
                    description="concurrent create",
                    severity="info",
                    payload={"i": i},
                ),
                OWNER.address,
            )
        except Exception as exc:  # noqa: BLE001
            errors.append(exc)
        finally:
            db.close()

    threads = [
        threading.Thread(target=create_one, args=(i,)) for i in range(8)
    ]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)

    assert not errors, errors
    db = TestingSession()
    try:
        rows = (
            db.query(Activity)
            .filter(Activity.agent_id == agent_id)
            .order_by(Activity.created_at.asc())
            .all()
        )
        assert len(rows) == 8
        # Linear chain: each prev_hash is the previous record_hash,
        # timestamps strictly increasing in chain order.
        for previous, current in zip(rows, rows[1:]):
            assert current.prev_hash == previous.record_hash
            assert current.created_at > previous.created_at
        assert len({r.prev_hash for r in rows}) == 8
        assert len({r.record_hash for r in rows}) == 8
    finally:
        db.close()


def _phase4_concurrent_anchor_calls(activity_ids, monkeypatch):
    """Call the endpoint function from threads with separate sessions."""
    import threading
    import time

    from app.routers.activities import anchor_activity_evm

    state = {"calls": 0, "active": 0, "max_active": 0}
    guard = threading.Lock()

    def slow_broadcast(agent_uuid, record_hash, prev_hash,
                       on_broadcast=None, on_prepared=None):
        with guard:
            state["calls"] += 1
            state["active"] += 1
            state["max_active"] = max(state["max_active"], state["active"])
            n = state["calls"]
        time.sleep(0.3)
        # Unique per activity (record_hash), like a real signed tx.
        tx_hash = "0x" + record_hash.removeprefix("0x")[:64]
        on_prepared(tx_hash, n, "0x1234")
        with guard:
            state["active"] -= 1
        return _phase4_result(record_hash, prev_hash, tx_hash)

    monkeypatch.setattr(
        evm_anchor, "broadcast_activity_anchor", slow_broadcast
    )

    results, errors = [], []

    def call(activity_id):
        db = TestingSession()
        try:
            row = anchor_activity_evm(
                activity_id, db, (OWNER.address, "jwt")
            )
            results.append((row.id, row.status, row.tx_hash))
        except Exception as exc:  # noqa: BLE001
            errors.append(exc)
        finally:
            db.close()

    threads = [
        threading.Thread(target=call, args=(aid,))
        for aid in activity_ids
    ]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)
    return state, results, errors


def test_concurrent_same_activity_broadcasts_once(
    client, owner_headers, monkeypatch
):
    _phase4_configure_evm(monkeypatch)
    agent_id, (activity,) = _phase4_agent_with_activities(
        client, owner_headers
    )
    state, results, errors = _phase4_concurrent_anchor_calls(
        [activity["id"], activity["id"]], monkeypatch
    )
    assert not errors, errors
    assert state["calls"] == 1
    assert len(results) == 2
    assert results[0] == results[1]
    assert results[0][1] == "confirmed"


def test_concurrent_same_agent_anchors_are_serialized(
    client, owner_headers, monkeypatch
):
    _phase4_configure_evm(monkeypatch)
    agent_id, activities = _phase4_agent_with_activities(
        client, owner_headers, count=2
    )
    state, results, errors = _phase4_concurrent_anchor_calls(
        [a["id"] for a in activities], monkeypatch
    )
    assert not errors, errors
    assert state["calls"] == 2
    assert state["max_active"] == 1


def test_concurrent_different_agents_anchor_in_parallel(
    client, owner_headers, monkeypatch
):
    _phase4_configure_evm(monkeypatch)
    _, (act_a,) = _phase4_agent_with_activities(client, owner_headers)
    _, (act_b,) = _phase4_agent_with_activities(client, owner_headers)
    state, results, errors = _phase4_concurrent_anchor_calls(
        [act_a["id"], act_b["id"]], monkeypatch
    )
    assert not errors, errors
    assert state["calls"] == 2
    # Per-agent locks do not block other agents. (Signer nonce
    # serialization lives inside the real broadcast, mocked here.)
    assert state["max_active"] == 2
