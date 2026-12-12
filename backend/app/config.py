from pathlib import Path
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
    gemini_model: str = "gemini-4-hydrogen"

    auto_scan_interval_minutes: int = 0

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
