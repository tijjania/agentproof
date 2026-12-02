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
