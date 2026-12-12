import os
from pathlib import Path
from typing import Any, Dict, Optional
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parent.parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    erpnext_url: str = "http://localhost:8080"
    erpnext_site: str = "erp.local"
    erpnext_admin_user: str = "Administrator"
    erpnext_admin_password: str = "admin"
    erpnext_api_key: str = ""
    erpnext_api_secret: str = ""

    company_name: str = "VietTech Solutions Co., Ltd"
    company_abbr: str = "VTS"
    default_currency: str = "VND"

    smtp_host: str = "localhost"
    smtp_port: int = 1025
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_use_tls: bool = False
    smtp_use_ssl: bool = False
    smtp_from_email: str = "ketoan@viettech.vn"
    smtp_from_name: str = "Phòng Kế toán & Công nợ - VietTech Solutions"

    # Real IMAP Inbound Email Reply Pull (e.g. imap.gmail.com:993 with App Password)
    imap_host: str = ""
    imap_port: int = 993
    imap_user: str = ""
    imap_password: str = ""
    imap_use_ssl: bool = True
    imap_folder: str = "INBOX"
    imap_poll_interval_minutes: int = 2  # Auto background IMAP poll interval (0 = manual only)

    portal_base_url: str = "http://localhost:5173"
    mailpit_url: str = "http://localhost:8025"

    # Security & runtime controls
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8080"
    api_auth_token: str = ""  # Optional Bearer/X-API-Key for admin endpoints
    bank_webhook_secret: str = ""  # Optional X-Webhook-Secret / Apikey for bank webhooks
    portal_hmac_secret: str = "viettech-erp-portal-dev-secret-change-in-prod"
    demo_mode: bool = True  # Allows demo customer switcher in portal without signed token

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    auto_scan_interval_minutes: int = 0

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()


def _format_env_value(val: Any) -> str:
    if isinstance(val, bool):
        return "true" if val else "false"
    text = str(val if val is not None else "")
    text = text.replace("\r", " ").replace("\n", " ")
    if any(ch in text for ch in (" ", "#", '"')) and not (text.startswith('"') and text.endswith('"')):
        escaped = text.replace("\\", "\\\\").replace('"', '\\"')
        return f'"{escaped}"'
    return text


def persist_env_updates(updates: Dict[str, Any], env_path: Optional[Path] = None) -> bool:
    """
    Persist runtime configuration updates back into `.env` so settings (SMTP, IMAP, Gemini)
    survive backend restarts. Skips touching the live `.env` automatically during pytest runs
    unless an explicit `env_path` is provided.
    """
    if not updates:
        return False
    if env_path is None and os.getenv("PYTEST_CURRENT_TEST"):
        return False

    target = env_path or (ROOT_DIR / ".env")
    lines = target.read_text(encoding="utf-8").splitlines() if target.exists() else []
    normalized = {k.strip().upper(): _format_env_value(v) for k, v in updates.items() if k and k.strip()}
    remaining = dict(normalized)
    new_lines = []

    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in line:
            new_lines.append(line)
            continue
        key = line.split("=", 1)[0].strip().upper()
        if key in remaining:
            new_lines.append(f"{key}={remaining.pop(key)}")
        else:
            new_lines.append(line)

    for key, val in remaining.items():
        new_lines.append(f"{key}={val}")

    target.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
    return True
