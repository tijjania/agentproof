"""AgentProof backend — FastAPI app factory + entrypoint."""
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import config, metaearth
from .database import init_db
from .routers import (
    activities,
    agents,
    analytics,
    apikeys,
    approvals,
    auth,
    blockchain,
    metaearth as me_router,
    reputation,
    risk,
    verify,
)

@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="AgentProof API",
    description=(
        "Decentralized trust and accountability infrastructure for autonomous "
        "AI agents, anchored to the Meta Earth testnet (mechain_400-1). "
        "Anchor honesty rule: a tx_hash is only ever recorded when a real "
        "transaction was broadcast; checkpoints reference live block height/hash."
    ),
    version=config.APP_VERSION,
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# Production frontend (Vercel) + local dev. Extend with CORS_ORIGINS
# (comma-separated) if another frontend origin is added later.
ALLOWED_ORIGINS = [
    "https://frontend-lemon-phi-92.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]
_extra_origins = [
    o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()
]
for _origin in _extra_origins:
    if _origin not in ALLOWED_ORIGINS:
        ALLOWED_ORIGINS.append(_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

API = "/api/v1"
for router in (
    auth.router,
    agents.router,
    activities.router,
    approvals.router,
    reputation.router,
    risk.router,
    analytics.router,
    verify.router,
    blockchain.router,
    apikeys.router,
    me_router.router,
):
    app.include_router(router, prefix=API)


@app.get("/health")
def health():
    me = metaearth.is_reachable()
    return {
        "status": "ok",
        "version": config.APP_VERSION,
        "db": "ok",
        "metaearth": me,
    }


@app.get("/")
def root():
    return {"service": "AgentProof API", "version": config.APP_VERSION, "docs": "/docs"}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
