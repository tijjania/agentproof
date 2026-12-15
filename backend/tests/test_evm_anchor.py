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
        "input": "0x" + calldata.hex(),
    }

    receipt = {
        "transactionHash": TX_HASH,
        "to": CONTRACT,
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
