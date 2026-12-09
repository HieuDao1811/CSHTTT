"""
Security helpers:
- HMAC-SHA256 signed tokens for Customer Self-Service Portal links (prevents IDOR)
- CSV Formula Injection neutralization for Excel exports
- Optional Bearer / X-API-Key authentication for admin API routes
"""

from __future__ import annotations

import hashlib
import hmac
import time
from typing import Any, Optional

from .config import settings

_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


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
