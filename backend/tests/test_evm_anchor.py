import pytest
from eth_abi import encode
from eth_utils import keccak

from app import config, evm_anchor


CONTRACT = "0x1111111111111111111111111111111111111111"
ANCHORER = "0x2222222222222222222222222222222222222222"
TX_HASH = "0x" + "a" * 64
AGENT_UUID = "agent-proof-recovery-test"
RECORD_HASH = "ab" * 32
PREV_HASH = "00" * 32
CHAIN_ID = 31337


def setup_recovery(monkeypatch):
    monkeypatch.setattr(config, "ME_EVM_RPC_URL", "http://mock.invalid")
    monkeypatch.setattr(config, "ME_EVM_CHAIN_ID", CHAIN_ID)
    monkeypatch.setattr(
        config, "ME_EVM_ACTIVITY_ANCHOR_ADDRESS", CONTRACT
    )

    agent_id = keccak(text=AGENT_UUID)
    record_hash = bytes.fromhex(RECORD_HASH)
    prev_hash = bytes.fromhex(PREV_HASH)

    calldata = (
        evm_anchor._selector(
            "anchorActivity(bytes32,bytes32,bytes32)"
        )
        + encode(
            ["bytes32", "bytes32", "bytes32"],
            [agent_id, record_hash, prev_hash],
        )
    )

    transaction = {
        "hash": TX_HASH,
        "to": CONTRACT,
        "from": ANCHORER,
        "chainId": hex(CHAIN_ID),
        "value": "0x0",
        "input": "0x" + calldata.hex(),
    }

    receipt = {
        "transactionHash": TX_HASH,
        "to": CONTRACT,
        "from": ANCHORER,
        "status": "0x1",
        "blockNumber": "0x10",
        "blockHash": "0x" + "b" * 64,
    }

    def fake_rpc(method, params=None):
        if method == "eth_chainId":
            return hex(CHAIN_ID)
        if method == "eth_getCode":
            return "0x60016000"
        if method == "eth_getTransactionByHash":
            return transaction
        if method == "eth_getBlockByNumber":
            return {
                "number": "0x10",
                "hash": receipt["blockHash"],
            }
        raise AssertionError(f"Unexpected RPC method: {method}")

    monkeypatch.setattr(evm_anchor, "_rpc", fake_rpc)
    monkeypatch.setattr(
        evm_anchor, "_get_anchorer", lambda: ANCHORER
    )
    monkeypatch.setattr(
        evm_anchor, "_wait_for_receipt", lambda tx_hash: receipt
    )
    monkeypatch.setattr(
        evm_anchor, "_verify_record", lambda agent, record: True
    )

    return transaction, receipt


def recover():
    return evm_anchor.confirm_activity_anchor(
        AGENT_UUID,
        RECORD_HASH,
        PREV_HASH,
        TX_HASH,
    )


def test_recovery_accepts_valid_transaction(monkeypatch):
    setup_recovery(monkeypatch)

    result = recover()

    assert result["status"] == "confirmed"
    assert result["verified"] is True
    assert result["tx_hash"] == TX_HASH
    assert result["chain_id"] == CHAIN_ID
    assert result["block_number"] == 16


@pytest.mark.parametrize(
    ("field", "value", "message"),
    [
        ("to", "0x3333333333333333333333333333333333333333",
         "destination"),
        ("from", "0x4444444444444444444444444444444444444444",
         "sender"),
        ("chainId", "0x1", "chain ID"),
        ("input", "0x12345678", "calldata"),
    ],
)
def test_recovery_rejects_modified_transaction(
    monkeypatch, field, value, message
):
    transaction, _ = setup_recovery(monkeypatch)
    transaction[field] = value

    with pytest.raises(evm_anchor.EvmAnchorError, match=message):
        recover()


def test_recovery_rejects_failed_receipt(monkeypatch):
    setup_recovery(monkeypatch)

    monkeypatch.setattr(
        evm_anchor,
        "_wait_for_receipt",
        lambda tx_hash: {
            "transactionHash": TX_HASH,
            "to": CONTRACT,
            "from": ANCHORER,
            "status": "0x0",
            "blockNumber": "0x10",
            "blockHash": "0x" + "b" * 64,
        },
    )

    with pytest.raises(evm_anchor.EvmAnchorError, match="reverted"):
        recover()


def test_recovery_rejects_unverified_record(monkeypatch):
    setup_recovery(monkeypatch)
    monkeypatch.setattr(
        evm_anchor, "_verify_record", lambda agent, record: False
    )

    with pytest.raises(
        evm_anchor.EvmAnchorError,
        match="Contract verification failed",
    ):
        recover()


def make_signed_recovery_transaction():
    from contextlib import nullcontext
    from eth_account import Account

    signer = Account.create()
    agent_id = keccak(text=AGENT_UUID)
    calldata = (
        evm_anchor._selector("anchorActivity(bytes32,bytes32,bytes32)")
        + encode(
            ["bytes32", "bytes32", "bytes32"],
            [
                agent_id,
                bytes.fromhex(RECORD_HASH),
                bytes.fromhex(PREV_HASH),
            ],
        )
    )

    signed = signer.sign_transaction({
        "chainId": CHAIN_ID,
        "nonce": 7,
        "to": CONTRACT,
        "value": 0,
        "data": "0x" + calldata.hex(),
        "gas": 150000,
        "gasPrice": 1000000000,
    })

    raw = "0x" + signed.raw_transaction.hex()
    tx_hash = "0x" + signed.hash.hex()

    return signer, raw, tx_hash


def setup_prepared_recovery(monkeypatch, known_transaction=None):
    from contextlib import nullcontext

    signer, raw, tx_hash = make_signed_recovery_transaction()

    monkeypatch.setattr(config, "ME_EVM_RPC_URL", "http://mock.invalid")
    monkeypatch.setattr(config, "ME_EVM_CHAIN_ID", CHAIN_ID)
    monkeypatch.setattr(
        config, "ME_EVM_ACTIVITY_ANCHOR_ADDRESS", CONTRACT
    )
    monkeypatch.setattr(
        evm_anchor, "_get_anchorer", lambda: signer.address
    )
    monkeypatch.setattr(
        evm_anchor, "signer_nonce_lock",
        lambda address: nullcontext()
    )
    monkeypatch.setattr(
        evm_anchor, "confirm_activity_anchor",
        lambda *args: {
            "status": "confirmed",
            "verified": True,
            "tx_hash": tx_hash,
        }
    )

    calls = []
    state = {"known": known_transaction}

    def fake_rpc(method, params=None):
        calls.append((method, params))

        if method == "eth_chainId":
            return hex(CHAIN_ID)
        if method == "eth_getCode":
            return "0x60016000"
        if method == "eth_getTransactionByHash":
            return state["known"]
        if method == "eth_getTransactionCount":
            return hex(7)
        if method == "eth_sendRawTransaction":
            state["known"] = {"hash": tx_hash}
            return tx_hash

        raise AssertionError(f"Unexpected RPC method: {method}")

    monkeypatch.setattr(evm_anchor, "_rpc", fake_rpc)

    return signer, raw, tx_hash, calls, state


def test_prepared_recovery_rebroadcasts_exact_saved_transaction(monkeypatch):
    _, raw, tx_hash, calls, _ = setup_prepared_recovery(monkeypatch)

    result = evm_anchor.resume_prepared_activity_anchor(
        AGENT_UUID, RECORD_HASH, PREV_HASH, tx_hash, 7, raw
    )

    assert result["status"] == "confirmed"
    assert result["tx_hash"] == tx_hash

    broadcast_calls = [
        params for method, params in calls
        if method == "eth_sendRawTransaction"
    ]
    assert broadcast_calls == [[raw]]


def test_prepared_recovery_does_not_rebroadcast_known_transaction(monkeypatch):
    _, raw, tx_hash, calls, _ = setup_prepared_recovery(
        monkeypatch, known_transaction={"hash": TX_HASH}
    )

    # Use the actual saved transaction hash as the known transaction.
    signer, raw, tx_hash = make_signed_recovery_transaction()

    # Reconfigure the mock with the matching transaction.
    setup = {"known": {"hash": tx_hash}}
    def fake_rpc(method, params=None):
        calls.append((method, params))
        if method == "eth_chainId":
            return hex(CHAIN_ID)
        if method == "eth_getCode":
            return "0x60016000"
        if method == "eth_getTransactionByHash":
            return setup["known"]
        raise AssertionError(f"Unexpected RPC method: {method}")

    monkeypatch.setattr(evm_anchor, "_get_anchorer", lambda: signer.address)
    monkeypatch.setattr(evm_anchor, "_rpc", fake_rpc)
    monkeypatch.setattr(
        evm_anchor, "confirm_activity_anchor",
        lambda *args: {"status": "confirmed", "verified": True, "tx_hash": tx_hash}
    )

    result = evm_anchor.resume_prepared_activity_anchor(
        AGENT_UUID, RECORD_HASH, PREV_HASH, tx_hash, 7, raw
    )

    assert result["status"] == "confirmed"
    assert not any(
        method == "eth_sendRawTransaction" for method, _ in calls
    )
    assert not any(
        method == "eth_getTransactionCount" for method, _ in calls
    )


def test_prepared_recovery_rejects_consumed_nonce(monkeypatch):
    _, raw, tx_hash, calls, _ = setup_prepared_recovery(monkeypatch)

    def fake_rpc(method, params=None):
        calls.append((method, params))
        if method == "eth_chainId":
            return hex(CHAIN_ID)
        if method == "eth_getCode":
            return "0x60016000"
        if method == "eth_getTransactionByHash":
            return None
        if method == "eth_getTransactionCount":
            return hex(8)
        raise AssertionError(f"Unexpected RPC method: {method}")

    monkeypatch.setattr(evm_anchor, "_rpc", fake_rpc)

    with pytest.raises(
        evm_anchor.EvmAnchorError,
        match="nonce has already been consumed",
    ):
        evm_anchor.resume_prepared_activity_anchor(
            AGENT_UUID, RECORD_HASH, PREV_HASH, tx_hash, 7, raw
        )

    assert not any(
        method == "eth_sendRawTransaction" for method, _ in calls
    )


def test_prepared_recovery_reports_uncertain_broadcast(monkeypatch):
    _, raw, tx_hash, calls, _ = setup_prepared_recovery(monkeypatch)

    def fake_rpc(method, params=None):
        calls.append((method, params))
        if method == "eth_chainId":
            return hex(CHAIN_ID)
        if method == "eth_getCode":
            return "0x60016000"
        if method == "eth_getTransactionByHash":
            if sum(
                1 for name, _ in calls
                if name == "eth_getTransactionByHash"
            ) == 1:
                return None
            raise evm_anchor.EvmAnchorError("RPC unavailable")
        if method == "eth_getTransactionCount":
            return hex(7)
        if method == "eth_sendRawTransaction":
            raise evm_anchor.EvmAnchorError("RPC timeout")
        raise AssertionError(f"Unexpected RPC method: {method}")

    monkeypatch.setattr(evm_anchor, "_rpc", fake_rpc)

    with pytest.raises(
        evm_anchor.EvmAnchorError,
        match="Broadcast outcome is uncertain",
    ):
        evm_anchor.resume_prepared_activity_anchor(
            AGENT_UUID, RECORD_HASH, PREV_HASH, tx_hash, 7, raw
        )



def test_recovery_rejects_noncanonical_block(monkeypatch):
    setup_recovery(monkeypatch)
    original_rpc = evm_anchor._rpc

    def fake_rpc(method, params=None):
        if method == "eth_getBlockByNumber":
            return {
                "number": "0x10",
                "hash": "0x" + "c" * 64,
            }
        return original_rpc(method, params)

    monkeypatch.setattr(evm_anchor, "_rpc", fake_rpc)

    with pytest.raises(
        evm_anchor.EvmAnchorError,
        match="Receipt block is not canonical",
    ):
        recover()


def test_recovery_rejects_missing_canonical_block(monkeypatch):
    setup_recovery(monkeypatch)
    original_rpc = evm_anchor._rpc

    def fake_rpc(method, params=None):
        if method == "eth_getBlockByNumber":
            return None
        return original_rpc(method, params)

    monkeypatch.setattr(evm_anchor, "_rpc", fake_rpc)

    with pytest.raises(
        evm_anchor.EvmAnchorError,
        match="not available on the canonical chain",
    ):
        recover()


# --- Phase 4 hardening additions ---

def test_rpc_http_error_does_not_leak_url_or_api_key(monkeypatch):
    import httpx

    secret_url = "https://rpc.example.com/v2/SUPERSECRETKEY"
    monkeypatch.setattr(config, "ME_EVM_RPC_URL", secret_url)

    class FakeClient:
        def __init__(self, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def post(self, url, json=None):
            request = httpx.Request("POST", url)
            response = httpx.Response(403, request=request)
            raise httpx.HTTPStatusError(
                f"Client error '403 Forbidden' for url '{url}'",
                request=request,
                response=response,
            )

    monkeypatch.setattr(evm_anchor.httpx, "Client", FakeClient)

    with pytest.raises(evm_anchor.EvmAnchorError) as excinfo:
        evm_anchor._rpc("eth_chainId", [])

    message = str(excinfo.value)
    assert "SUPERSECRETKEY" not in message
    assert "rpc.example.com" not in message
    assert "403" in message


def test_rpc_connect_error_does_not_leak_url(monkeypatch):
    import httpx

    monkeypatch.setattr(
        config, "ME_EVM_RPC_URL", "https://rpc.example.com/v2/SECRET2"
    )

    class FakeClient:
        def __init__(self, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def post(self, url, json=None):
            raise httpx.ConnectError(
                f"Failed to connect to {url}",
                request=httpx.Request("POST", url),
            )

    monkeypatch.setattr(evm_anchor.httpx, "Client", FakeClient)

    with pytest.raises(evm_anchor.EvmAnchorError) as excinfo:
        evm_anchor._rpc("eth_chainId", [])

    assert "SECRET2" not in str(excinfo.value)
    assert "rpc.example.com" not in str(excinfo.value)


def test_hex_int_accepts_hex_and_int_rejects_malformed():
    assert evm_anchor._hex_int("0x10", "x") == 16
    assert evm_anchor._hex_int(16, "x") == 16
    assert evm_anchor._hex_int("0x0", "x") == 0
    for bad in (None, True, 1.5, "zz", "", {}, []):
        with pytest.raises(evm_anchor.EvmAnchorError):
            evm_anchor._hex_int(bad, "x")


def test_recovery_rejects_nonzero_value(monkeypatch):
    transaction, _ = setup_recovery(monkeypatch)
    transaction["value"] = "0x1"

    with pytest.raises(evm_anchor.EvmAnchorError, match="transfers value"):
        recover()


def test_recovery_rejects_wrong_transaction_hash_field(monkeypatch):
    transaction, _ = setup_recovery(monkeypatch)
    transaction["hash"] = "0x" + "9" * 64

    with pytest.raises(evm_anchor.EvmAnchorError, match="hash does not match"):
        recover()


def test_recovery_rejects_receipt_from_mismatch(monkeypatch):
    setup_recovery(monkeypatch)
    monkeypatch.setattr(
        evm_anchor,
        "_wait_for_receipt",
        lambda tx_hash: {
            "transactionHash": TX_HASH,
            "to": CONTRACT,
            "from": "0x4444444444444444444444444444444444444444",
            "status": "0x1",
            "blockNumber": "0x10",
            "blockHash": "0x" + "b" * 64,
        },
    )

    with pytest.raises(evm_anchor.EvmAnchorError, match="Receipt sender"):
        recover()


def test_recovery_accepts_integer_rpc_quantities(monkeypatch):
    transaction, receipt = setup_recovery(monkeypatch)
    transaction["chainId"] = CHAIN_ID
    transaction["value"] = 0
    receipt["status"] = 1
    receipt["blockNumber"] = 16

    result = recover()
    assert result["status"] == "confirmed"
    assert result["block_number"] == 16


def test_recovery_malformed_chain_id_is_anchor_error_not_type_error(monkeypatch):
    setup_recovery(monkeypatch)
    original_rpc = evm_anchor._rpc

    def fake_rpc(method, params=None):
        if method == "eth_chainId":
            return {"unexpected": "object"}
        return original_rpc(method, params)

    monkeypatch.setattr(evm_anchor, "_rpc", fake_rpc)

    with pytest.raises(evm_anchor.EvmAnchorError, match="chain ID"):
        recover()


def setup_broadcast(monkeypatch, receipt_overrides=None):
    """Mock RPC for the full broadcast path with a real signer key."""
    from contextlib import nullcontext
    from eth_account import Account

    signer = Account.create()
    monkeypatch.setattr(config, "ME_EVM_RPC_URL", "http://mock.invalid")
    monkeypatch.setattr(config, "ME_EVM_CHAIN_ID", CHAIN_ID)
    monkeypatch.setattr(config, "ME_EVM_ACTIVITY_ANCHOR_ADDRESS", CONTRACT)
    monkeypatch.setattr(
        config, "ME_EVM_PRIVATE_KEY", signer.key.hex()
    )
    monkeypatch.setattr(evm_anchor, "_get_anchorer", lambda: signer.address)
    monkeypatch.setattr(
        evm_anchor, "_get_last_anchor",
        lambda agent_id: bytes.fromhex(PREV_HASH),
    )
    monkeypatch.setattr(evm_anchor, "_verify_record", lambda a, r: True)
    monkeypatch.setattr(
        evm_anchor, "signer_nonce_lock", lambda address: nullcontext()
    )

    state = {"raw": None, "tx_hash": None}

    def fake_rpc(method, params=None):
        if method == "eth_chainId":
            return hex(CHAIN_ID)
        if method == "eth_getCode":
            return "0x60016000"
        if method == "eth_getTransactionCount":
            return "0x7"
        if method == "eth_gasPrice":
            return "0x3b9aca00"
        if method == "eth_estimateGas":
            return "0x249f0"
        if method == "eth_sendRawTransaction":
            state["raw"] = params[0]
            from eth_utils import keccak as _k
            from hexbytes import HexBytes
            state["tx_hash"] = "0x" + _k(HexBytes(params[0])).hex()
            return state["tx_hash"]
        if method == "eth_getTransactionReceipt":
            receipt = {
                "transactionHash": state["tx_hash"],
                "to": CONTRACT,
                "from": signer.address,
                "status": "0x1",
                "blockNumber": "0x10",
                "blockHash": "0x" + "b" * 64,
            }
            receipt.update(receipt_overrides or {})
            return receipt
        if method == "eth_getBlockByNumber":
            return {"number": "0x10", "hash": "0x" + "b" * 64}
        raise AssertionError(f"Unexpected RPC method: {method}")

    monkeypatch.setattr(evm_anchor, "_rpc", fake_rpc)
    return signer, state


def test_broadcast_success_persists_prepared_before_send(monkeypatch):
    signer, state = setup_broadcast(monkeypatch)
    events = []

    def on_prepared(tx_hash, nonce, raw):
        # At persistence time nothing may have been broadcast yet.
        assert state["raw"] is None
        events.append((tx_hash, nonce, raw))

    result = evm_anchor.broadcast_activity_anchor(
        AGENT_UUID, RECORD_HASH, PREV_HASH, on_prepared=on_prepared
    )

    assert result["status"] == "confirmed"
    assert result["verified"] is True
    assert len(events) == 1
    prepared_hash, prepared_nonce, prepared_raw = events[0]
    assert prepared_nonce == 7
    assert prepared_hash == result["tx_hash"]
    # The exact persisted bytes are what was broadcast.
    assert state["raw"] == prepared_raw


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"transactionHash": "0x" + "9" * 64}, "Receipt transaction hash"),
        ({"to": "0x3333333333333333333333333333333333333333"},
         "Receipt destination"),
        ({"from": "0x4444444444444444444444444444444444444444"},
         "Receipt sender"),
        ({"status": "0x0"}, "reverted"),
        ({"status": "not-hex"}, "receipt status"),
    ],
)
def test_broadcast_rejects_unauthenticated_receipt(
    monkeypatch, overrides, message
):
    setup_broadcast(monkeypatch, receipt_overrides=overrides)

    with pytest.raises(evm_anchor.EvmAnchorError, match=message):
        evm_anchor.broadcast_activity_anchor(
            AGENT_UUID, RECORD_HASH, PREV_HASH
        )


def test_broadcast_rejects_wrong_signer(monkeypatch):
    setup_broadcast(monkeypatch)
    monkeypatch.setattr(
        evm_anchor, "_get_anchorer",
        lambda: "0x2222222222222222222222222222222222222222",
    )

    with pytest.raises(evm_anchor.EvmAnchorError, match="authorized anchorer"):
        evm_anchor.broadcast_activity_anchor(
            AGENT_UUID, RECORD_HASH, PREV_HASH
        )


def test_broadcast_rejects_missing_contract_code(monkeypatch):
    setup_broadcast(monkeypatch)
    original_rpc = evm_anchor._rpc

    def fake_rpc(method, params=None):
        if method == "eth_getCode":
            return "0x"
        return original_rpc(method, params)

    monkeypatch.setattr(evm_anchor, "_rpc", fake_rpc)

    with pytest.raises(evm_anchor.EvmAnchorError, match="No contract code"):
        evm_anchor.broadcast_activity_anchor(
            AGENT_UUID, RECORD_HASH, PREV_HASH
        )


def test_recovery_derives_chain_id_from_eip155_v(monkeypatch):
    """Real nodes omit chainId for legacy txs; v encodes it."""
    transaction, _ = setup_recovery(monkeypatch)
    del transaction["chainId"]
    transaction["v"] = hex(CHAIN_ID * 2 + 35)

    result = recover()
    assert result["status"] == "confirmed"


def test_recovery_rejects_v_for_wrong_chain(monkeypatch):
    transaction, _ = setup_recovery(monkeypatch)
    del transaction["chainId"]
    transaction["v"] = hex(1 * 2 + 35)

    with pytest.raises(evm_anchor.EvmAnchorError, match="chain ID"):
        recover()


def test_recovery_rejects_chain_id_v_disagreement(monkeypatch):
    transaction, _ = setup_recovery(monkeypatch)
    transaction["v"] = hex(1 * 2 + 35)

    with pytest.raises(evm_anchor.EvmAnchorError, match="EIP-155"):
        recover()
