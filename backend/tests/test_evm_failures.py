"""Phase 6 failure-mode tests for the EVM anchoring RPC layer.

These cover RPC transport failures and pending-receipt behaviour that
must surface as sanitized EvmAnchorError values — never as raw
exceptions, leaked RPC URLs/keys, or false success claims. All RPC
access is mocked; no network or testnet interaction occurs.
"""
import httpx
import pytest

from app import config, evm_anchor


@pytest.fixture(autouse=True)
def _rpc_configured(monkeypatch):
    monkeypatch.setattr(
        config, "ME_EVM_RPC_URL", "http://rpc.invalid:8545/secret-key"
    )


class _FakeResponse:
    def __init__(self, body=None, status_code=200, json_error=False):
        self._body = body
        self.status_code = status_code
        self._json_error = json_error

    def raise_for_status(self):
        if self.status_code >= 400:
            request = httpx.Request("POST", config.ME_EVM_RPC_URL)
            response = httpx.Response(self.status_code, request=request)
            raise httpx.HTTPStatusError(
                "error", request=request, response=response
            )

    def json(self):
        if self._json_error:
            raise ValueError("not json")
        return self._body


def _install_client(monkeypatch, handler):
    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def post(self, url, json=None):
            return handler(url, json)

    monkeypatch.setattr(evm_anchor.httpx, "Client", FakeClient)


def test_rpc_timeout_is_sanitized(monkeypatch):
    def handler(url, payload):
        raise httpx.ReadTimeout("timed out", request=httpx.Request("POST", url))

    _install_client(monkeypatch, handler)
    with pytest.raises(evm_anchor.EvmAnchorError) as excinfo:
        evm_anchor._rpc("eth_chainId")
    message = str(excinfo.value)
    assert "ReadTimeout" in message
    assert "secret-key" not in message
    assert "rpc.invalid" not in message


def test_rpc_connection_refused_is_sanitized(monkeypatch):
    def handler(url, payload):
        raise httpx.ConnectError("refused", request=httpx.Request("POST", url))

    _install_client(monkeypatch, handler)
    with pytest.raises(evm_anchor.EvmAnchorError) as excinfo:
        evm_anchor._rpc("eth_getCode", ["0x" + "11" * 20, "latest"])
    assert "ConnectError" in str(excinfo.value)
    assert "secret-key" not in str(excinfo.value)


def test_rpc_http_500_reports_status_only(monkeypatch):
    _install_client(
        monkeypatch, lambda url, payload: _FakeResponse(status_code=500)
    )
    with pytest.raises(evm_anchor.EvmAnchorError) as excinfo:
        evm_anchor._rpc("eth_chainId")
    assert "HTTP 500" in str(excinfo.value)
    assert "secret-key" not in str(excinfo.value)


def test_rpc_malformed_json_is_anchor_error(monkeypatch):
    _install_client(
        monkeypatch, lambda url, payload: _FakeResponse(json_error=True)
    )
    with pytest.raises(evm_anchor.EvmAnchorError):
        evm_anchor._rpc("eth_chainId")


def test_rpc_missing_result_is_anchor_error(monkeypatch):
    _install_client(
        monkeypatch,
        lambda url, payload: _FakeResponse(body={"jsonrpc": "2.0", "id": 1}),
    )
    with pytest.raises(evm_anchor.EvmAnchorError, match="no result"):
        evm_anchor._rpc("eth_chainId")


def test_rpc_error_message_is_truncated(monkeypatch):
    long_message = "x" * 1000
    _install_client(
        monkeypatch,
        lambda url, payload: _FakeResponse(
            body={"error": {"code": -32000, "message": long_message}}
        ),
    )
    with pytest.raises(evm_anchor.EvmAnchorError) as excinfo:
        evm_anchor._rpc("eth_sendRawTransaction", ["0x00"])
    assert len(str(excinfo.value)) < 300


def test_rpc_null_result_is_returned_for_pending_receipt(monkeypatch):
    """eth_getTransactionReceipt legitimately returns null while pending;
    that must not be confused with a missing-result error."""
    _install_client(
        monkeypatch,
        lambda url, payload: _FakeResponse(
            body={"jsonrpc": "2.0", "id": 1, "result": None}
        ),
    )
    assert evm_anchor._rpc("eth_getTransactionReceipt", ["0x" + "ab" * 32]) is None


def test_wait_for_receipt_times_out_without_claiming_success(monkeypatch):
    monkeypatch.setattr(evm_anchor, "_rpc", lambda method, params=None: None)
    monkeypatch.setattr(evm_anchor.time, "sleep", lambda seconds: None)
    with pytest.raises(
        evm_anchor.EvmAnchorError, match="receipt is still pending"
    ):
        evm_anchor._wait_for_receipt("0x" + "ab" * 32, timeout=0)


def test_wait_for_receipt_returns_receipt_when_mined(monkeypatch):
    receipt = {"status": "0x1", "transactionHash": "0x" + "ab" * 32}
    calls = {"count": 0}

    def fake_rpc(method, params=None):
        calls["count"] += 1
        return None if calls["count"] == 1 else receipt

    monkeypatch.setattr(evm_anchor, "_rpc", fake_rpc)
    monkeypatch.setattr(evm_anchor.time, "sleep", lambda seconds: None)
    assert evm_anchor._wait_for_receipt("0x" + "ab" * 32, timeout=30) is receipt


def test_broadcast_rejects_wrong_chain_id_before_signing(monkeypatch):
    monkeypatch.setattr(config, "ME_EVM_PRIVATE_KEY", "0x" + "11" * 32)
    monkeypatch.setattr(
        config,
        "ME_EVM_ACTIVITY_ANCHOR_ADDRESS",
        "0x" + "22" * 20,
    )
    monkeypatch.setattr(config, "ME_EVM_CHAIN_ID", 400)
    # RPC reports a different chain (e.g. local Hardhat 31337): the
    # broadcast must refuse before any signing or sending.
    monkeypatch.setattr(
        evm_anchor, "_rpc", lambda method, params=None: hex(31337)
    )
    with pytest.raises(evm_anchor.EvmAnchorError, match="Wrong EVM network"):
        evm_anchor.broadcast_activity_anchor(
            "00000000-0000-0000-0000-000000000001",
            "ab" * 32,
            "00" * 32,
        )


def test_broadcast_requires_configured_signer(monkeypatch):
    monkeypatch.setattr(config, "ME_EVM_PRIVATE_KEY", "")
    with pytest.raises(evm_anchor.EvmAnchorError, match="signer is not configured"):
        evm_anchor.broadcast_activity_anchor(
            "00000000-0000-0000-0000-000000000001",
            "ab" * 32,
            "00" * 32,
        )
