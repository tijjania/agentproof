"""Meta Earth live-data router — proxies the real testnet, 502 if down."""
from fastapi import APIRouter, HTTPException

from .. import metaearth

router = APIRouter(prefix="/metaearth", tags=["metaearth"])


@router.get("/status")
def status():
    try:
        return metaearth.fetch_status()
    except metaearth.MetaEarthUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/block/{height}")
def block(height: int):
    if height < 1:
        raise HTTPException(status_code=400, detail="height must be >= 1")
    try:
        return metaearth.fetch_block(height)
    except metaearth.MetaEarthUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
