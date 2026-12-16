"""Blockchain: real anchor records + live Meta Earth checkpoint."""
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from .. import metaearth
from ..database import get_db
from ..models import Anchor
from ..schemas import AnchorOut

router = APIRouter(prefix="/blockchain", tags=["blockchain"])


@router.get("/transactions")
def list_transactions(
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    """Anchors list (real records only) + live Meta Earth block checkpoint."""
    anchors = (
        db.query(Anchor).order_by(Anchor.created_at.desc()).limit(limit).all()
    )
    try:
        checkpoint = metaearth.fetch_latest_block_checkpoint()
    except metaearth.MetaEarthUnavailable:
        checkpoint = None
    return {
        "anchors": [AnchorOut.model_validate(a) for a in anchors],
        "live_checkpoint": checkpoint,
        "note": (
            "tx_hash is only present when a real transaction was broadcast on "
            "Meta Earth; checkpointed anchors reference the live block height/hash."
        ),
    }


@router.get("/evm/status")
def evm_status():
    """Meta Earth EVM (chain ID 400) deployment/connectivity status.

    Never returns secrets: the service wallet is reported by public
    address only, derived from the configured key without exposing it.
    Until contracts are deployed and configured this honestly reports
    NOT_DEPLOYED / unconfigured rather than inventing addresses.
    """
    from .. import config, evm_anchor

    configured = bool(
        config.ME_EVM_RPC_URL
        and config.ME_EVM_ACTIVITY_ANCHOR_ADDRESS
        and config.ME_EVM_PRIVATE_KEY
    )
    result = {
        "network": "Meta Earth EVM Testnet",
        "chain_id": config.ME_EVM_CHAIN_ID,
        "configured": configured,
        "deployment_status": "CONFIGURED" if configured else "NOT_DEPLOYED",
        "activity_anchor_address": config.ME_EVM_ACTIVITY_ANCHOR_ADDRESS or None,
        "service_wallet_address": None,
        "service_wallet_balance_wei": None,
        "rpc_reachable": False,
        "rpc_chain_id": None,
        "latest_block_number": None,
        "note": (
            "Hub checkpoints (mechain_400-1) are not EVM transactions. "
            "EVM anchoring requires deployed contracts and explicit "
            "deployment authorization."
        ),
    }
    if config.ME_EVM_PRIVATE_KEY:
        try:
            from eth_account import Account

            result["service_wallet_address"] = Account.from_key(
                config.ME_EVM_PRIVATE_KEY
            ).address
        except Exception:
            result["service_wallet_address"] = None
    if config.ME_EVM_RPC_URL:
        try:
            chain = evm_anchor._rpc("eth_chainId", [])
            result["rpc_chain_id"] = evm_anchor._hex_int(chain, "chainId")
            result["rpc_reachable"] = True
            block = evm_anchor._rpc("eth_blockNumber", [])
            result["latest_block_number"] = evm_anchor._hex_int(block, "blockNumber")
            if result["service_wallet_address"]:
                bal = evm_anchor._rpc(
                    "eth_getBalance", [result["service_wallet_address"], "latest"]
                )
                result["service_wallet_balance_wei"] = str(
                    evm_anchor._hex_int(bal, "balance")
                )
        except Exception:
            result["rpc_reachable"] = False
    return result


@router.get("/evm/transactions")
def evm_transactions(limit: int = Query(default=50, ge=1, le=200), db: Session = Depends(get_db)):
    """Real EVM anchor records only (empty until deployment + anchoring)."""
    from ..models import EvmAnchor
    from ..schemas import EvmAnchorOut

    rows = db.query(EvmAnchor).order_by(EvmAnchor.created_at.desc()).limit(limit).all()
    return {"evm_anchors": [EvmAnchorOut.model_validate(r) for r in rows]}
