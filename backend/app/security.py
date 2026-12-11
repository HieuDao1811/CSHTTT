"""
Security helpers:
- HMAC-SHA256 signed tokens for Customer Self-Service Portal links (prevents IDOR)
- CSV Formula Injection neutralization for Excel exports
- Optional Bearer / X-API-Key authentication for admin API routes
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from typing import Any, Dict, List, Optional

from .config import settings

_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_session_token(
    user: str,
    full_name: str,
    roles: List[str],
    ttl_seconds: int = 86400 // 2,
) -> str:
    """
    Create a stateless HMAC-SHA256 signed session token (`<base64url-json>.<sig>`)
    after verifying the user's real password against ERPNext `/api/method/login`.
    """
    now = int(time.time())
    payload = {
        "sub": user,
        "name": full_name,
        "roles": sorted(set(roles)),
        "iat": now,
        "exp": now + max(300, ttl_seconds),
    }
    encoded = _b64url_encode(json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))
    sig = hmac.new(
        settings.portal_hmac_secret.encode("utf-8"),
        encoded.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    return f"{encoded}.{sig}"


def verify_session_token(token: Optional[str]) -> Optional[Dict[str, Any]]:
    """Verify HMAC-SHA256 signature and expiry of a user session token."""
    if not token or "." not in token:
        return None
    parts = token.split(".", 1)
    if len(parts) != 2:
        return None
    encoded, sig = parts
    expected = hmac.new(
        settings.portal_hmac_secret.encode("utf-8"),
        encoded.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        payload = json.loads(_b64url_decode(encoded).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(payload, dict):
        return None
    exp = payload.get("exp")
    if not isinstance(exp, int) or exp < int(time.time()):
        return None
    if not payload.get("sub"):
        return None
    return payload


def generate_portal_token(invoice_name: str, ttl_seconds: int = 86400 * 30) -> str:
    """Create a signed expiring token `exp.sig` scoped to a single invoice."""
    exp = int(time.time()) + max(60, ttl_seconds)
    msg = f"{invoice_name}:{exp}".encode("utf-8")
    sig = hmac.new(settings.portal_hmac_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()[:32]
    return f"{exp}.{sig}"


def verify_portal_token(invoice_name: str, token: Optional[str]) -> bool:
    """Verify HMAC signature and expiry for a Customer Portal invoice token."""
    if not token or "." not in token:
        return False
    parts = token.split(".", 1)
    if len(parts) != 2:
        return False
    exp_raw, sig = parts
    try:
        exp = int(exp_raw)
    except ValueError:
        return False
    if exp < int(time.time()):
        return False
    msg = f"{invoice_name}:{exp}".encode("utf-8")
    expected = hmac.new(settings.portal_hmac_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()[:32]
    return hmac.compare_digest(sig, expected)


def sanitize_csv_cell(value: Any) -> Any:
    """Neutralize Excel CSV formula injection (DDE/formulas starting with =, +, -, @)."""
    if not isinstance(value, str) or not value:
        return value
    if value.startswith(_CSV_FORMULA_PREFIXES):
        return "'" + value
    return value
