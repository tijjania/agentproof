"""AgentProof backend configuration."""
import os

from dotenv import load_dotenv

load_dotenv()

SECRET_KEY = os.environ.get("SECRET_KEY", "dev-only-secret-change-in-production")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_MINUTES = int(os.environ.get("JWT_EXPIRE_MINUTES", "1440"))
DATABASE_URL = os.environ.get(
    "DATABASE_URL", "sqlite:///./agentproof.db"
)
# Meta Earth (testnet) — verified live 2026-12-02
ME_RPC_URL = os.environ.get(
    "ME_RPC_URL", "https://beta-hub-26657.explorer-testnet.me"
)
ME_REST_URL = os.environ.get(
    "ME_REST_URL", "https://beta-hub-1317.explorer-testnet.me"
)
ME_EXPLORER_URL = os.environ.get(
    "ME_EXPLORER_URL", "https://www.explorer-testnet.me"
)
ME_CHAIN_ID = "mechain_400-1"
ME_HTTP_TIMEOUT = float(os.environ.get("ME_HTTP_TIMEOUT", "15"))
ME_STATUS_CACHE_SECONDS = 10
APP_VERSION = "0.1.0"
NONCE_TTL_SECONDS = 600
