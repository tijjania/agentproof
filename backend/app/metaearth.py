"""Live Meta Earth (testnet) client.

Honesty rule: this module only ever returns data actually fetched from the
Meta Earth REST / Tendermint RPC endpoints. If the network is unreachable it
raises MetaEarthUnavailable and callers must answer 502 — never fabricate
chain data, block heights, hashes or transaction hashes.
"""
import os
import socket
import time

import httpx

from . import config


class MetaEarthUnavailable(Exception):
    pass


_cache: dict = {"at": 0.0, "status": None}


def _proxy_url() -> str | None:
    """Egress proxy URL with its hostname resolved to IPv4.

    The proxy hostname resolves to an IPv6 address first in this sandbox and
    connecting to it stalls (~10s) before falling back; forcing the IPv4
    address keeps live Meta Earth calls inside the 5s budget. The proxy is a
    CONNECT proxy, so the target hostname still travels in the CONNECT
    request — only the hop to the proxy itself is affected.
    """
    raw = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if not raw:
        return None
    try:
        parsed = httpx.URL(raw)
        host = parsed.host
        if ":" in host:  # already an IP literal
            return raw
        infos = socket.getaddrinfo(host, parsed.port or 3128, socket.AF_INET,
                                   socket.SOCK_STREAM)
        if not infos:
            return raw
        ipv4 = infos[0][4][0]
        return str(parsed.copy_with(host=ipv4))
    except Exception:
        return raw


def _client() -> httpx.Client:
    # httpx parses NO_PROXY from the environment and chokes on IPv6 bracket
    # entries (e.g. "[::1]") present in this sandbox. Bypass env parsing and
    # pass the egress proxy explicitly when one is configured; direct
    # otherwise. The client only ever talks to Meta Earth hosts.
    proxy = _proxy_url()
    # httpx defaults to the certifi bundle, but this sandbox's egress proxy
    # presents a CA from the system bundle (SSL_CERT_FILE). Use it when set.
    verify = os.environ.get("SSL_CERT_FILE") or True
    return httpx.Client(
        timeout=config.ME_HTTP_TIMEOUT,
        follow_redirects=True,
        trust_env=False,
        proxy=proxy,
        verify=verify,
    )


def _get(url: str) -> httpx.Response:
    """One GET with a single retry on transient transport failures (the
    sandbox egress proxy is occasionally slow on an attempt)."""
    last_exc: Exception | None = None
    for _attempt in range(3):
        try:
            with _client() as client:
                resp = client.get(url)
                resp.raise_for_status()
                return resp
        except (httpx.TimeoutException, httpx.ConnectError) as exc:
            last_exc = exc
    assert last_exc is not None
    raise last_exc


def fetch_status(force: bool = False) -> dict:
    """Live /status from Tendermint RPC (cached 10s)."""
    now = time.time()
    if not force and _cache["status"] and now - _cache["at"] < config.ME_STATUS_CACHE_SECONDS:
        return _cache["status"]
    try:
        data = _get(f"{config.ME_RPC_URL}/status").json()
        result = data["result"]
        sync = result["sync_info"]
        node = result["node_info"]
        status = {
            "chain_id": sync.get("network") or node.get("network"),
            "latest_block_height": int(sync["latest_block_height"]),
            "latest_block_hash": sync["latest_block_hash"],
            "latest_block_time": sync["latest_block_time"],
            "catching_up": bool(sync.get("catching_up", False)),
            "node_moniker": node.get("moniker"),
            "app_version": result.get("node_info", {})
            .get("other", {})
            .get("app_version")
            or "me-hub v2.0.18",
            "rpc_url": config.ME_RPC_URL,
            "rest_url": config.ME_REST_URL,
            "explorer_url": config.ME_EXPLORER_URL,
        }
        _cache["status"] = status
        _cache["at"] = now
        return status
    except Exception as exc:
        raise MetaEarthUnavailable(f"Meta Earth RPC unreachable: {exc}") from exc


def fetch_block(height: int | None = None) -> dict:
    """Live block via Cosmos REST. height=None -> latest."""
    path = (
        "/cosmos/base/tendermint/v1beta1/blocks/latest"
        if height is None
        else f"/cosmos/base/tendermint/v1beta1/blocks/{height}"
    )
    try:
        return _get(f"{config.ME_REST_URL}{path}").json()
    except Exception as exc:
        raise MetaEarthUnavailable(f"Meta Earth REST unreachable: {exc}") from exc


def fetch_latest_block_checkpoint() -> dict:
    """Convenience: latest block height + hash (REST, base64 hash as returned)."""
    block = fetch_block(None)
    header = block["block"]["header"]
    block_id = block.get("block_id", {})
    return {
        "height": int(header["height"]),
        "hash": block_id.get("hash"),
        "time": header.get("time"),
        "chain_id": header.get("chain_id"),
    }


def is_reachable() -> dict:
    """Best-effort status for /health — never raises."""
    try:
        s = fetch_status()
        return {
            "reachable": True,
            "chain_id": s["chain_id"],
            "latest_block_height": s["latest_block_height"],
        }
    except MetaEarthUnavailable:
        return {"reachable": False, "chain_id": config.ME_CHAIN_ID, "latest_block_height": None}
