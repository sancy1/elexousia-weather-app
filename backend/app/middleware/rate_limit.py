"""
FILE: backend/app/middleware/rate_limit.py
Rate limiting middleware for API endpoints
"""

import asyncio
import ipaddress
import os
from collections import defaultdict
from time import time

from fastapi import Request, status
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.logging_config import get_logger

logger = get_logger(__name__)


def _parse_trusted_proxies() -> list:
    """Parse TRUSTED_PROXY_IPS (comma-separated IPs/CIDRs) into network objects."""
    networks = []
    raw = (settings.TRUSTED_PROXY_IPS or "").strip()
    if not raw:
        return networks
    for entry in raw.split(","):
        entry = entry.strip()
        if not entry:
            continue
        try:
            if "/" in entry:
                networks.append(ipaddress.ip_network(entry, strict=False))
            else:
                networks.append(ipaddress.ip_network(f"{entry}/32", strict=False))
        except ValueError:
            logger.warning(f"Invalid TRUSTED_PROXY_IPS entry ignored: {entry!r}")
    return networks


def _ip_in_networks(ip_str: str, networks: list) -> bool:
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return any(addr in net for net in networks)


def _peer_is_trusted_proxy(peer_host: str) -> bool:
    """
    Decide whether the direct peer is allowed to supply forwarding headers.

    Trusted when:
    1. The peer IP is listed in TRUSTED_PROXY_IPS (explicit IPs/CIDRs), or
    2. The app is running on Render (RENDER env var is set by the platform —
       server-side only, not client-controllable).
    """
    if not peer_host:
        return False
    networks = _parse_trusted_proxies()
    if networks and _ip_in_networks(peer_host, networks):
        return True
    # Render's edge proxy always sets X-Forwarded-For; the RENDER env var is
    # injected by the platform and cannot be spoofed by clients.
    if os.getenv("RENDER"):
        return True
    return False


def get_client_ip(request: Request) -> str:
    """
    Resolve the real client IP without trusting spoofable headers.

    Forwarding headers (CF-Connecting-IP, X-Real-IP, X-Forwarded-For) are ONLY
    honored when the direct peer is a trusted proxy. When trusted, the
    right-most X-Forwarded-For entry that is not itself a known proxy is used
    (proxies append the client IP last; attacker-supplied entries appear
    earlier in the chain and are ignored).

    Otherwise the direct peer address is returned and all forwarding headers
    are ignored — a client cannot spoof its IP by sending headers.
    """
    peer = request.client.host if request.client else None
    if not peer:
        return "unknown"

    if not _peer_is_trusted_proxy(peer):
        return peer

    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        entries = [e.strip() for e in forwarded.split(",") if e.strip()]
        networks = _parse_trusted_proxies()
        # Walk right-to-left: the right-most entry is appended by our own
        # trusted proxy and is the real client. Skip any entries that are
        # themselves known proxies (multi-proxy chains).
        for entry in reversed(entries):
            if networks and _ip_in_networks(entry, networks):
                continue
            return entry
        # Every entry looked like a proxy — fall back to the left-most.
        if entries:
            return entries[0]

    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()

    cf_ip = request.headers.get("cf-connecting-ip")
    if cf_ip:
        return cf_ip.strip()

    return peer


class RateLimiter:
    """
    In-memory rate limiter using sliding window algorithm.
    For production, consider using Redis for distributed rate limiting.
    """

    def __init__(self):
        # Store request counts: {key: [(timestamp, count), ...]}
        self.requests: dict[str, list] = defaultdict(list)
        self.lock = asyncio.Lock()

    def _get_key(self, request: Request, limit_type: str) -> str:
        """Generate a unique key for rate limiting based on type.

        request.client is typed as ``Address | None`` — it is None when the
        connection comes from a non-TCP transport (e.g. test client, unix
        socket).  We fall back to "unknown" so we never crash on a missing
        client address.
        """
        client_host = get_client_ip(request)

        if limit_type == "user":
            # For user-based limiting, use token if authenticated, else IP.
            # Frontend authenticates via HttpOnly cookie; API clients may use Bearer.
            auth_header = request.headers.get("Authorization")
            if auth_header and auth_header.startswith("Bearer "):
                token = auth_header.replace("Bearer ", "")
                return f"user:{token}"
            cookie_token = request.cookies.get("session_token")
            if cookie_token:
                return f"user:{cookie_token}"
            return f"ip:{client_host}"
        elif limit_type == "ip":
            return f"ip:{client_host}"
        else:
            return f"ip:{client_host}"

    def _clean_old_requests(self, key: str, window_seconds: int):
        """Remove requests older than the time window."""
        now = time()
        self.requests[key] = [
            (timestamp, count)
            for timestamp, count in self.requests[key]
            if now - timestamp < window_seconds
        ]

    async def check_rate_limit(
        self, request: Request, limit: int, window_seconds: int, limit_type: str = "user"
    ) -> bool:
        """
        Check if the request should be rate limited.

        Args:
            request: FastAPI request object
            limit: Maximum requests allowed
            window_seconds: Time window in seconds
            limit_type: "user" or "ip"

        Returns:
            True if allowed, False if rate limited
        """
        async with self.lock:
            key = self._get_key(request, limit_type)
            now = time()

            # Clean old requests
            self._clean_old_requests(key, window_seconds)

            # Count requests in window
            request_count = sum(count for _, count in self.requests[key])

            if request_count >= limit:
                logger.warning(f"Rate limit exceeded for {key}: {request_count}/{limit}")
                return False

            # Add this request
            self.requests[key].append((now, 1))
            return True


# Global rate limiter instance
rate_limiter = RateLimiter()


# Rate limit configuration per endpoint
RATE_LIMITS = {
    # Chat endpoint - 30 req/min (Ollama is slow)
    "/api/chat": {"limit": 30, "window": 60, "type": "user"},
    "/api/chat/stop": {"limit": 30, "window": 60, "type": "user"},
    # Weather endpoints - 100 req/min (WeatherAPI limits)
    "/api/weather/auto": {"limit": 100, "window": 60, "type": "ip"},
    "/api/weather/current": {"limit": 100, "window": 60, "type": "ip"},
    "/api/weather/forecast": {"limit": 100, "window": 60, "type": "ip"},
    "/api/weather/hourly": {"limit": 100, "window": 60, "type": "ip"},
    "/api/weather/detail": {"limit": 100, "window": 60, "type": "ip"},
    "/api/weather/compare": {"limit": 100, "window": 60, "type": "ip"},
    "/api/weather/wear": {"limit": 100, "window": 60, "type": "ip"},
    # Auth callback endpoints - 30 req/min per real client IP.
    # Callbacks are protected by single-use codes + state param, so 30/min
    # is still brute-force safe while tolerating retries/shared NAT IPs.
    # NOTE: /api/auth/google and /api/auth/github (initiation redirects) are
    # exempt from rate limiting entirely - see _RATE_LIMIT_EXEMPT_PATHS.
    "/api/auth/google/callback": {"limit": 30, "window": 60, "type": "ip"},
    "/api/auth/github/callback": {"limit": 30, "window": 60, "type": "ip"},
    # Default - 200 req/min for all other routes
    "default": {"limit": 200, "window": 60, "type": "user"},
}


# Paths that bypass rate limiting entirely. OAuth initiation endpoints only
# redirect to Google/GitHub - there is nothing to brute-force, and proxy
# chains can make the client IP unreliable, so they must never 429 a login.
_RATE_LIMIT_EXEMPT_PATHS = {
    "/api/auth/google",
    "/api/auth/github",
}


async def rate_limit_middleware(request: Request, call_next):
    """
    FastAPI middleware for rate limiting.

    IMPORTANT: This middleware runs BEFORE CORSMiddleware processes the
    response (due to FastAPI's reverse middleware stack order). To prevent
    CORS errors when we short-circuit a request (e.g. return 429), we must
    manually inject the required CORS headers into any response we generate.
    """
    # ── Always pass OPTIONS preflight through untouched ──────────────────
    # The CORS middleware handles OPTIONS; we must never block it here.
    if request.method == "OPTIONS":
        return await call_next(request)

    path = request.url.path

    # Exempt paths (OAuth initiation redirects) skip rate limiting entirely
    if path in _RATE_LIMIT_EXEMPT_PATHS:
        return await call_next(request)

    # Get rate limit config for this path
    config = RATE_LIMITS.get(path, RATE_LIMITS["default"])

    # Check rate limit
    allowed = await rate_limiter.check_rate_limit(
        request, limit=config["limit"], window_seconds=config["window"], limit_type=config["type"]
    )

    if not allowed:
        # Build the 429 response and manually add CORS headers so the
        # browser can read it instead of getting a opaque network error.
        origin = request.headers.get("origin", "")
        response = JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content={
                "detail": f"Rate limit exceeded on {path}: {config['limit']} requests per {config['window']} seconds",
                "limit": config["limit"],
                "window": config["window"],
                "path": path,
            },
        )
        if origin:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Access-Control-Allow-Credentials"] = "true"
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, DELETE, OPTIONS"
            response.headers["Access-Control-Allow-Headers"] = "*"
        response.headers["Retry-After"] = str(config["window"])
        return response

    # Process request normally
    response = await call_next(request)

    # Add rate-limit informational headers
    response.headers["X-RateLimit-Limit"] = str(config["limit"])
    response.headers["X-RateLimit-Window"] = str(config["window"])

    return response
