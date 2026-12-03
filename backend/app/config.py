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
    smtp_from_email: str = "ketoan@viettech.vn"
    smtp_from_name: str = "Phòng Kế toán & Công nợ - VietTech Solutions"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-4-hydrogen"

    auto_scan_interval_minutes: int = 0


settings = Settings()
