"""Dashboard completion endpoints: EVM status/history/persisted anchor."""
import sys
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402

TEST_DB = Path(__file__).resolve().parent / "test_dashboard.db"
engine = create_engine(f"sqlite:///{TEST_DB}", connect_args={"check_same_thread": False}, poolclass=NullPool)
TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def _override_db():
    db = TestingSession()
    try:
        yield db
    finally:
        db.close()

@pytest.fixture(scope="module")
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    app.dependency_overrides[get_db] = _override_db
    yield TestClient(app)
    app.dependency_overrides.pop(get_db, None)

def test_evm_status_honest_not_deployed(client):
    r = client.get("/api/v1/blockchain/evm/status")
    assert r.status_code == 200
    body = r.json()
    assert body["chain_id"] == 400
    assert body["deployment_status"] in ("NOT_DEPLOYED", "CONFIGURED")
    assert "private" not in str(body).lower()

def test_evm_transactions_list(client):
    r = client.get("/api/v1/blockchain/evm/transactions")
    assert r.status_code == 200
    assert isinstance(r.json()["evm_anchors"], list)

def test_get_evm_anchor_unknown_activity_404(client):
    r = client.get("/api/v1/activities/nope/anchor/evm")
    assert r.status_code == 404
