"""SQLAlchemy engine/session setup. SQLite by default, Postgres via DATABASE_URL.

Production (Render + Neon PostgreSQL): set DATABASE_URL to the Neon
connection string, e.g.
  postgresql://<user>:<password>@<host>/<db>?sslmode=require
No credentials live in this repo — DATABASE_URL comes from the environment
(Render dashboard / Neon console). Neon requires SSL; if the URL carries no
sslmode parameter we add sslmode=require here.

Driver (do not change one without the other): the Postgres dialect is
pinned to Psycopg 3 (``postgresql+psycopg://``) and requirements.txt
installs ``psycopg[binary]>=3.2``. In SQLAlchemy 2.0 a bare
``postgresql://`` URL also defaults to the Psycopg 3 dialect, so
installing only psycopg2-binary fails at import with
``ModuleNotFoundError: No module named 'psycopg'`` — that was the Render
failure this pin fixes.
"""
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import DATABASE_URL


def _normalize_database_url(url: str) -> tuple[str, dict]:
    """Normalise a Postgres URL for SQLAlchemy + Neon, or pass SQLite through.

    The dialect is pinned to Psycopg 3 (``postgresql+psycopg://``) so the
    driver in requirements.txt is the one SQLAlchemy actually loads.
    Accepts Neon/Heroku-style ``postgres://``, bare ``postgresql://``, and
    a stale ``postgresql+psycopg2://`` URL (converted — psycopg2 is no
    longer a dependency).
    """
    if url.startswith("sqlite"):
        return url, {"check_same_thread": False}
    # Heroku/Neon-style postgres:// is not a SQLAlchemy dialect name.
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql+psycopg2://"):
        url = "postgresql+psycopg://" + url[len("postgresql+psycopg2://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    if url.startswith("postgresql+psycopg://"):
        parsed = urlparse(url)
        query = dict(parse_qsl(parsed.query))
        # Neon enforces TLS; default to sslmode=require when unset.
        query.setdefault("sslmode", "require")
        url = urlunparse(parsed._replace(query=urlencode(query)))
        return url, {}
    return url, {}


DATABASE_URL_NORMALIZED, connect_args = _normalize_database_url(DATABASE_URL)

engine = create_engine(
    DATABASE_URL_NORMALIZED,
    connect_args=connect_args,
    # Neon (and Render) close idle connections; verify before reuse.
    pool_pre_ping=True,
    pool_recycle=300,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


@event.listens_for(Engine, "connect")
def _sqlite_concurrency_pragmas(dbapi_connection, _record):
    """Make local SQLite safe for concurrent writers.

    WAL lets readers proceed while one writer commits, and a generous
    busy_timeout makes contending writers queue instead of failing with
    "database is locked" (e.g. parallel activity creation/anchoring).
    Production PostgreSQL is unaffected. Registered on the Engine class
    so test engines get the same behaviour as the application engine.
    """
    if dbapi_connection.__class__.__module__.startswith("sqlite3"):
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA busy_timeout=30000")
        finally:
            cursor.close()


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db():
    from . import models  # noqa: F401  (registers models)

    Base.metadata.create_all(bind=engine)
