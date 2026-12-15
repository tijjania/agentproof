
"""EVM transaction service for AgentProof ActivityAnchor.

This service is separate from the Meta Earth Hub checkpoint service.
It broadcasts genuine EVM transactions and verifies their receipts.
"""
import time
from typing import Any, Callable

import httpx
from eth_abi import decode, encode
from eth_account import Account
from eth_account._utils.legacy_transactions import Transaction
from hexbytes import HexBytes
from eth_utils import keccak, to_checksum_address, is_address

from . import config
from .nonce_lock import signer_nonce_lock


class EvmAnchorError(Exception):
    """Raised when EVM anchoring cannot be completed safely."""


def _rpc(method: str, params: list | None = None) -> Any:
    """Execute one JSON-RPC request."""
    if not config.ME_EVM_RPC_URL:
        raise EvmAnchorError("EVM RPC URL is not configured")

    try:
        # trust_env=False: the RPC endpoint is explicitly configured;
        # ambient proxy environment variables must never reroute (or
        # observe) signed-transaction traffic.
        with httpx.Client(
            timeout=config.ME_EVM_HTTP_TIMEOUT, trust_env=False
        ) as client:
            response = client.post(
                config.ME_EVM_RPC_URL,
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": method,
                    "params": params or [],
                },
            )
        response.raise_for_status()
        body = response.json()
    except httpx.HTTPStatusError as exc:
        # Never include the exception text: httpx embeds the full request
        # URL, which may contain an RPC API key, and this message reaches
        # API responses. The status code is safe to report.
        raise EvmAnchorError(
            f"EVM RPC request failed ({method}): "
            f"HTTP {exc.response.status_code}"
        ) from exc
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as exc:
        raise EvmAnchorError(
            f"EVM RPC request failed ({method}): "
            f"{type(exc).__name__}"
        ) from exc

    if body.get("error"):
        message = str(body["error"].get("message", "unknown error"))[:200]
        raise EvmAnchorError(f"EVM RPC error ({method}): {message}")

    if "result" not in body:
        raise EvmAnchorError("EVM RPC returned no result")

    return body["result"]


def _hex_int(value: Any, field: str) -> int:
    """Parse an RPC quantity that may be a hex string or a plain integer.

    Standard JSON-RPC returns hex strings, but some clients return ints.
    Anything else is a malformed response and must surface as an
    EvmAnchorError, never an uncaught TypeError/ValueError (HTTP 500).
    """
    if isinstance(value, bool):
        raise EvmAnchorError(f"Invalid {field} in RPC response")
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        try:
            return int(value, 16)
        except ValueError as exc:
            raise EvmAnchorError(
                f"Invalid {field} in RPC response"
            ) from exc
    raise EvmAnchorError(f"Invalid {field} in RPC response")


def _bytes32(value: str, field: str) -> bytes:
    """Convert exactly 32 bytes of hexadecimal data into bytes."""
    normalized = value.removeprefix("0x")

    if len(normalized) != 64:
        raise EvmAnchorError(f"{field} must contain exactly 32 bytes")

    try:
        return bytes.fromhex(normalized)
    except ValueError as exc:
        raise EvmAnchorError(f"{field} is not valid hexadecimal") from exc


def _selector(signature: str) -> bytes:
    """Return the first four bytes of a Solidity function signature hash."""
    return keccak(text=signature)[:4]


def _contract_call(data: bytes) -> bytes:
    """Execute a read-only contract call."""
    result = _rpc(
        "eth_call",
        [
            {
                "to": config.ME_EVM_ACTIVITY_ANCHOR_ADDRESS,
                "data": "0x" + data.hex(),
            },
            "latest",
        ],
    )

    try:
        return bytes.fromhex(result.removeprefix("0x"))
    except (AttributeError, ValueError) as exc:
        raise EvmAnchorError("Invalid contract call response") from exc


def _get_anchorer() -> str:
    """Read the configured contract's authorized transaction signer."""
    raw = _contract_call(_selector("anchorer()"))

    try:
        (address,) = decode(["address"], raw)
        return to_checksum_address(address)
    except Exception as exc:
        raise EvmAnchorError("Could not read contract anchorer") from exc


def _get_last_anchor(agent_id: bytes) -> bytes:
    """Read the current on-chain chain head for an agent."""
    data = _selector("getLastAnchor(bytes32)") + encode(
        ["bytes32"], [agent_id]
    )

    raw = _contract_call(data)

    try:
        (last_hash,) = decode(["bytes32"], raw)
        return last_hash
    except Exception as exc:
        raise EvmAnchorError("Could not read the agent's last anchor") from exc


def _verify_record(agent_id: bytes, record_hash: bytes) -> bool:
    """Verify that the record exists for this specific agent."""
    data = _selector("verifyChain(bytes32,bytes32)") + encode(
        ["bytes32", "bytes32"],
        [agent_id, record_hash],
    )

    raw = _contract_call(data)

    try:
        (verified,) = decode(["bool"], raw)
        return bool(verified)
    except Exception as exc:
        raise EvmAnchorError("Could not decode contract verification") from exc


def _verify_canonical_block(receipt: dict) -> tuple[int, str]:
    """Verify that a transaction receipt belongs to the canonical block."""
    try:
        block_number = _hex_int(receipt["blockNumber"], "receipt block number")
        receipt_hash = receipt["blockHash"]
    except (KeyError, TypeError) as exc:
        raise EvmAnchorError("Receipt has invalid block information") from exc

    if not isinstance(receipt_hash, str) or len(receipt_hash) != 66:
        raise EvmAnchorError("Receipt has an invalid block hash")

    block = _rpc(
        "eth_getBlockByNumber",
        [hex(block_number), False],
    )

    if block is None:
        raise EvmAnchorError("Receipt block is not available on the canonical chain")

    canonical_hash = block.get("hash")
    if not isinstance(canonical_hash, str):
        raise EvmAnchorError("Canonical block response has no valid hash")

    if canonical_hash.lower() != receipt_hash.lower():
        raise EvmAnchorError("Receipt block is not canonical")

    return block_number, receipt_hash


def _wait_for_receipt(tx_hash: str, timeout: int = 90) -> dict:
    """Wait for a transaction receipt without assuming broadcast means success."""
    deadline = time.monotonic() + timeout

    while time.monotonic() < deadline:
        receipt = _rpc("eth_getTransactionReceipt", [tx_hash])

        if receipt is not None:
            return receipt

        time.sleep(1)

    raise EvmAnchorError(
        "Transaction was broadcast but its receipt is still pending"
    )


def broadcast_activity_anchor(
    agent_uuid: str,
    record_hash_hex: str,
    prev_hash_hex: str,
    on_broadcast: Callable[[str], None] | None = None,
    on_prepared: Callable[[str, int, str], None] | None = None,
) -> dict:
    """Broadcast and verify one ActivityAnchor transaction.

    The configured signer must match ActivityAnchor.anchorer().
    The on-chain chain head must match the supplied previous hash.
    """
    if not config.ME_EVM_RPC_URL:
        raise EvmAnchorError("EVM RPC URL is not configured")

    if not config.ME_EVM_PRIVATE_KEY:
        raise EvmAnchorError("EVM transaction signer is not configured")

    contract = config.ME_EVM_ACTIVITY_ANCHOR_ADDRESS

    if not contract or not is_address(contract):
        raise EvmAnchorError("Invalid or missing ActivityAnchor contract address")

    contract = to_checksum_address(contract)

    # Confirm the RPC is connected to the configured network.
    actual_chain_id = _hex_int(_rpc("eth_chainId"), "chain ID")

    if actual_chain_id != config.ME_EVM_CHAIN_ID:
        raise EvmAnchorError(
            f"Wrong EVM network: expected {config.ME_EVM_CHAIN_ID}, "
            f"received {actual_chain_id}"
        )

    # Derive the backend signer locally. Never transmit the private key.
    try:
        signer = Account.from_key(config.ME_EVM_PRIVATE_KEY)
        signer_address = to_checksum_address(signer.address)
    except Exception as exc:
        raise EvmAnchorError("Invalid EVM signer private key") from exc

    # Confirm that the contract actually exists.
    contract_code = _rpc("eth_getCode", [contract, "latest"])

    if not contract_code or contract_code == "0x":
        raise EvmAnchorError("No contract code found at the configured address")

    # The backend signer must be the contract's authorized anchorer.
    authorized_anchorer = _get_anchorer()

    if signer_address != authorized_anchorer:
        raise EvmAnchorError(
            "Configured signer does not match the contract's authorized anchorer"
        )

    # UUIDs are mapped deterministically to bytes32 using Keccak-256.
    agent_id = keccak(text=agent_uuid)
    record_hash = _bytes32(record_hash_hex, "record_hash")
    prev_hash = _bytes32(prev_hash_hex, "prev_hash")

    # Serialize chain-head checks and nonce allocation for this signer.
    # The lock is held until the broadcast hash is persisted.
    with signer_nonce_lock(signer_address):
        current_head = _get_last_anchor(agent_id)

        if current_head != prev_hash:
            raise EvmAnchorError(
                "On-chain chain head does not match this activity's previous hash. "
                "Anchor earlier activities first."
            )

        calldata = (
            _selector("anchorActivity(bytes32,bytes32,bytes32)")
            + encode(
                ["bytes32", "bytes32", "bytes32"],
                [agent_id, record_hash, prev_hash],
            )
        )

        transaction = {
            "chainId": actual_chain_id,
            "nonce": _hex_int(
                _rpc("eth_getTransactionCount", [signer_address, "pending"]),
                "signer nonce",
            ),
            "to": contract,
            "value": 0,
            "data": "0x" + calldata.hex(),
            "gasPrice": _hex_int(_rpc("eth_gasPrice"), "gas price"),
        }

        estimated_gas = _hex_int(
            _rpc(
                "eth_estimateGas",
                [
                    {
                        "from": signer_address,
                        "to": contract,
                        "value": "0x0",
                        "data": transaction["data"],
                    }
                ],
            ),
            "gas estimate",
        )

        transaction["gas"] = estimated_gas * 120 // 100

        signed = signer.sign_transaction(transaction)
        raw_transaction = "0x" + signed.raw_transaction.hex()
        expected_tx_hash = "0x" + signed.hash.hex()
        nonce = transaction["nonce"]

        # Persist the exact signed transaction before submitting it.
        # If persistence fails, no broadcast is attempted.
        if on_prepared is not None:
            on_prepared(expected_tx_hash, nonce, raw_transaction)

        tx_hash = _rpc("eth_sendRawTransaction", [raw_transaction])

        if tx_hash.lower() != expected_tx_hash.lower():
            raise EvmAnchorError(
                "RPC returned a transaction hash different from the signed transaction"
            )

        if on_broadcast is not None:
            on_broadcast(tx_hash)

    # Wait for the actual transaction receipt.
    receipt = _wait_for_receipt(tx_hash)

    # Authenticate the receipt exactly as recovery does: a buggy or
    # malicious RPC must not be able to substitute another transaction's
    # receipt for the one we broadcast.
    if (receipt.get("transactionHash") or "").lower() != tx_hash.lower():
        raise EvmAnchorError("Receipt transaction hash does not match")

    if (receipt.get("to") or "").lower() != contract.lower():
        raise EvmAnchorError("Receipt destination does not match ActivityAnchor")

    if (receipt.get("from") or "").lower() != signer_address.lower():
        raise EvmAnchorError("Receipt sender does not match the signer")

    receipt_status = _hex_int(receipt.get("status", "0x0"), "receipt status")

    if receipt_status != 1:
        raise EvmAnchorError(
            f"EVM transaction reverted: {tx_hash}"
        )

    block_number, block_hash = _verify_canonical_block(receipt)

    # Verify contract state after successful execution.
    verified = _verify_record(agent_id, record_hash)

    if not verified:
        raise EvmAnchorError(
            "Transaction succeeded but the contract did not verify the record"
        )

    return {
        "agent_id_bytes32": "0x" + agent_id.hex(),
        "record_hash": record_hash.hex(),
        "prev_hash": prev_hash.hex(),
        "chain_id": actual_chain_id,
        "contract_address": contract,
        "tx_hash": tx_hash,
        "block_number": block_number,
        "block_hash": block_hash,
        "status": "confirmed",
        "verified": True,
    }




def confirm_activity_anchor(
    agent_uuid: str,
    record_hash_hex: str,
    prev_hash_hex: str,
    tx_hash: str,
) -> dict:
    """Recover an already-broadcast transaction after authenticating its contents."""
    if not config.ME_EVM_RPC_URL:
        raise EvmAnchorError("EVM RPC URL is not configured")

    contract = config.ME_EVM_ACTIVITY_ANCHOR_ADDRESS
    if not contract or not is_address(contract):
        raise EvmAnchorError("Invalid or missing ActivityAnchor contract address")

    contract = to_checksum_address(contract)
    actual_chain_id = _hex_int(_rpc("eth_chainId"), "chain ID")

    if actual_chain_id != config.ME_EVM_CHAIN_ID:
        raise EvmAnchorError("Wrong EVM network during transaction recovery")

    contract_code = _rpc("eth_getCode", [contract, "latest"])
    if not contract_code or contract_code == "0x":
        raise EvmAnchorError("ActivityAnchor contract is not deployed")

    if not isinstance(tx_hash, str) or len(tx_hash) != 66 or not tx_hash.startswith("0x"):
        raise EvmAnchorError("Invalid transaction hash")

    agent_id = keccak(text=agent_uuid)
    record_hash = _bytes32(record_hash_hex, "record_hash")
    prev_hash = _bytes32(prev_hash_hex, "prev_hash")

    # Retrieve and authenticate the actual transaction.
    transaction = _rpc("eth_getTransactionByHash", [tx_hash])
    if transaction is None:
        raise EvmAnchorError("Broadcast transaction cannot be found")

    if transaction.get("hash", "").lower() != tx_hash.lower():
        raise EvmAnchorError("Transaction hash does not match")

    if (transaction.get("to") or "").lower() != contract.lower():
        raise EvmAnchorError("Transaction destination is not the ActivityAnchor contract")

    authorized_anchorer = _get_anchorer()
    if (transaction.get("from") or "").lower() != authorized_anchorer.lower():
        raise EvmAnchorError("Transaction sender is not the authorized anchorer")

    # Many nodes omit chainId for legacy (type-0) transactions; the
    # EIP-155 v value encodes it. Derive from v when absent, and
    # require agreement when both are present.
    transaction_chain_id = transaction.get("chainId")
    v_value = transaction.get("v")
    derived_chain_id = None
    if v_value is not None:
        v_int = _hex_int(v_value, "transaction v")
        if v_int >= 35:
            derived_chain_id = (v_int - 35) // 2
    if transaction_chain_id is not None:
        parsed_chain_id = _hex_int(
            transaction_chain_id, "transaction chain ID"
        )
        if (
            derived_chain_id is not None
            and derived_chain_id != parsed_chain_id
        ):
            raise EvmAnchorError(
                "Transaction chain ID does not match its EIP-155 signature"
            )
        transaction_chain_id = parsed_chain_id
    else:
        transaction_chain_id = derived_chain_id
    if transaction_chain_id != actual_chain_id:
        raise EvmAnchorError("Transaction chain ID does not match configured network")

    if _hex_int(transaction.get("value", "0x0"), "transaction value") != 0:
        raise EvmAnchorError("Transaction unexpectedly transfers value")

    expected_calldata = (
        _selector("anchorActivity(bytes32,bytes32,bytes32)")
        + encode(
            ["bytes32", "bytes32", "bytes32"],
            [agent_id, record_hash, prev_hash],
        )
    )
    actual_calldata = transaction.get("input") or transaction.get("data") or "0x"

    if actual_calldata.lower() != ("0x" + expected_calldata.hex()).lower():
        raise EvmAnchorError("Transaction calldata does not match the expected activity")

    receipt = _wait_for_receipt(tx_hash)

    if receipt.get("transactionHash", "").lower() != tx_hash.lower():
        raise EvmAnchorError("Receipt transaction hash does not match")

    if (receipt.get("to") or "").lower() != contract.lower():
        raise EvmAnchorError("Receipt destination does not match ActivityAnchor")

    if (receipt.get("from") or "").lower() != authorized_anchorer.lower():
        raise EvmAnchorError("Receipt sender is not the authorized anchorer")

    if _hex_int(receipt.get("status", "0x0"), "receipt status") != 1:
        raise EvmAnchorError(f"EVM transaction reverted: {tx_hash}")

    block_number, block_hash = _verify_canonical_block(receipt)

    if not _verify_record(agent_id, record_hash):
        raise EvmAnchorError("Contract verification failed after recovery")

    return {
        "agent_id_bytes32": "0x" + agent_id.hex(),
        "record_hash": record_hash.hex(),
        "prev_hash": prev_hash.hex(),
        "tx_hash": tx_hash,
        "chain_id": actual_chain_id,
        "contract_address": contract,
        "block_number": block_number,
        "block_hash": block_hash,
        "status": "confirmed",
        "verified": True,
    }


def resume_prepared_activity_anchor(
    agent_uuid: str,
    record_hash_hex: str,
    prev_hash_hex: str,
    tx_hash: str,
    nonce: int,
    raw_transaction: str,
) -> dict:
    """Safely resume the exact persisted signed transaction."""
    if not config.ME_EVM_RPC_URL:
        raise EvmAnchorError("EVM RPC URL is not configured")

    contract = config.ME_EVM_ACTIVITY_ANCHOR_ADDRESS
    if not contract or not is_address(contract):
        raise EvmAnchorError("Invalid or missing ActivityAnchor contract address")
    contract = to_checksum_address(contract)

    if not isinstance(tx_hash, str) or len(tx_hash) != 66 or not tx_hash.startswith("0x"):
        raise EvmAnchorError("Invalid transaction hash")

    if not isinstance(nonce, int) or nonce < 0:
        raise EvmAnchorError("Saved transaction nonce is invalid")

    if not isinstance(raw_transaction, str) or not raw_transaction.startswith("0x"):
        raise EvmAnchorError("Saved signed transaction is missing or invalid")

    actual_chain_id = _hex_int(_rpc("eth_chainId"), "chain ID")
    if actual_chain_id != config.ME_EVM_CHAIN_ID:
        raise EvmAnchorError("Wrong EVM network during transaction recovery")

    code = _rpc("eth_getCode", [contract, "latest"])
    if not code or code == "0x":
        raise EvmAnchorError("ActivityAnchor contract is not deployed")

    try:
        raw = HexBytes(raw_transaction)
        decoded = Transaction.from_bytes(raw)
        fields = decoded.as_dict()
        calculated_hash = "0x" + keccak(raw).hex()
        recovered_signer = to_checksum_address(
            Account.recover_transaction(raw)
        )
    except Exception as exc:
        raise EvmAnchorError(
            "Saved signed transaction cannot be decoded"
        ) from exc

    if calculated_hash.lower() != tx_hash.lower():
        raise EvmAnchorError("Saved transaction hash does not match signed bytes")

    if int(decoded.nonce) != nonce:
        raise EvmAnchorError("Saved transaction nonce does not match")

    v = int(fields["v"])
    if v < 35:
        raise EvmAnchorError("Saved transaction is not EIP-155 protected")

    transaction_chain_id = (v - 35) // 2
    if transaction_chain_id != actual_chain_id:
        raise EvmAnchorError("Saved transaction chain ID does not match")

    destination = fields["to"]
    if isinstance(destination, bytes):
        destination = destination.hex()
    elif isinstance(destination, str):
        destination = destination.removeprefix("0x")
    else:
        raise EvmAnchorError("Saved transaction destination is invalid")

    if destination.lower() != contract.removeprefix("0x").lower():
        raise EvmAnchorError(
            "Saved transaction destination is not ActivityAnchor"
        )

    agent_id = keccak(text=agent_uuid)
    record_hash = _bytes32(record_hash_hex, "record_hash")
    prev_hash = _bytes32(prev_hash_hex, "prev_hash")

    expected_calldata = (
        _selector("anchorActivity(bytes32,bytes32,bytes32)")
        + encode(
            ["bytes32", "bytes32", "bytes32"],
            [agent_id, record_hash, prev_hash],
        )
    )

    if bytes(fields["data"]) != expected_calldata:
        raise EvmAnchorError(
            "Saved transaction calldata does not match the activity"
        )

    if int(fields["value"]) != 0:
        raise EvmAnchorError(
            "Saved transaction unexpectedly transfers value"
        )

    authorized_anchorer = _get_anchorer()
    if recovered_signer.lower() != authorized_anchorer.lower():
        raise EvmAnchorError(
            "Saved transaction signer is not the authorized anchorer"
        )

    # Serialize recovery with all other nonce allocations for this signer.
    with signer_nonce_lock(recovered_signer):
        known_transaction = _rpc(
            "eth_getTransactionByHash", [tx_hash]
        )

        if known_transaction is None:
            pending_nonce = _hex_int(
                _rpc(
                    "eth_getTransactionCount",
                    [recovered_signer, "pending"],
                ),
                "signer nonce",
            )

            # A higher pending nonce means another transaction has already
            # consumed this nonce. Never silently replace that transaction.
            if pending_nonce > nonce:
                raise EvmAnchorError(
                    "Saved transaction nonce has already been consumed "
                    "by another transaction; manual investigation required"
                )

            try:
                submitted_hash = _rpc(
                    "eth_sendRawTransaction",
                    [raw_transaction],
                )
                if submitted_hash.lower() != tx_hash.lower():
                    raise EvmAnchorError(
                        "RPC returned a different hash for the saved transaction"
                    )
            except EvmAnchorError as submit_error:
                # The RPC may have accepted the transaction despite a timeout.
                # Check once, but preserve an explicit uncertainty error if
                # the follow-up RPC request also fails.
                try:
                    known_after_submit = _rpc(
                        "eth_getTransactionByHash", [tx_hash]
                    )
                except EvmAnchorError as check_error:
                    raise EvmAnchorError(
                        "Broadcast outcome is uncertain. The exact signed "
                        "transaction remains saved; retry recovery later."
                    ) from check_error

                if known_after_submit is None:
                    raise submit_error

    # Receipt waiting happens outside the signer lock.
    return confirm_activity_anchor(
        agent_uuid,
        record_hash_hex,
        prev_hash_hex,
        tx_hash,
    )
