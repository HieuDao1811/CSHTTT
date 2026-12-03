"""
ERPNext / Frappe REST API Client
Single Source of Truth connector: all accounting balances, invoices, bank transactions,
project budgets, Debt Follow Up records, and Reminder Event audit trails live in ERPNext.
"""

from __future__ import annotations

import json
import urllib.parse
from typing import Any, Dict, List, Optional

import requests

from .config import settings


class ERPNextError(Exception):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.message = message


class ERPNextClient:
    def __init__(self) -> None:
        self.base_url = settings.erpnext_url.rstrip("/")
        self.session = requests.Session()
        self.session.headers.update({"Accept": "application/json"})
        self._authenticated = False
        self._apply_auth()

    def _apply_auth(self) -> None:
        if settings.erpnext_api_key and settings.erpnext_api_secret:
            self.session.headers["Authorization"] = (
                f"token {settings.erpnext_api_key}:{settings.erpnext_api_secret}"
            )
            self._authenticated = True

    def ensure_auth(self) -> None:
        if self._authenticated:
            return
        r = self.session.post(
            f"{self.base_url}/api/method/login",
            data={
                "usr": settings.erpnext_admin_user,
                "pwd": settings.erpnext_admin_password,
            },
            timeout=15,
        )
        if r.status_code >= 400:
            raise ERPNextError(r.status_code, f"ERPNext login failed: {r.text[:300]}")
        self._authenticated = True

    def _request(self, method: str, path: str, retry_auth: bool = True, **kwargs) -> Any:
        self.ensure_auth()
        url = f"{self.base_url}{path}"
        timeout = kwargs.pop("timeout", 30)
        try:
            r = self.session.request(method, url, timeout=timeout, **kwargs)
        except requests.RequestException as exc:
            raise ERPNextError(503, f"Cannot reach ERPNext at {self.base_url}: {exc}") from exc

        if r.status_code in (401, 403) and retry_auth:
            # Fallback from expired token/cookie to fresh session login
            self.session.headers.pop("Authorization", None)
            self._authenticated = False
            self.ensure_auth()
            return self._request(method, path, retry_auth=False, timeout=timeout, **kwargs)

        if r.status_code >= 400:
            detail = r.text
            try:
                body = r.json()
                detail = body.get("exception") or body.get("_server_messages") or body.get("message") or r.text
            except Exception:
                pass
            raise ERPNextError(r.status_code, f"ERPNext {method} {path} ({r.status_code}): {str(detail)[:500]}")

        data = r.json()
        if "data" in data:
            return data["data"]
        if "message" in data:
            return data["message"]
        return data

    def ping(self) -> bool:
        try:
            r = requests.get(f"{self.base_url}/api/method/ping", timeout=4)
            return r.status_code == 200 and "pong" in r.text
        except Exception:
            return False

    def get_list(
        self,
        doctype: str,
        filters: Any = None,
        fields: Optional[List[str]] = None,
        order_by: Optional[str] = None,
        limit: int = 200,
    ) -> List[Dict[str, Any]]:
        params: Dict[str, Any] = {"limit_page_length": limit}
        if filters is not None:
            params["filters"] = json.dumps(filters)
        if fields is not None:
            params["fields"] = json.dumps(fields)
        if order_by:
            params["order_by"] = order_by
        encoded_dt = urllib.parse.quote(doctype, safe="")
        res = self._request("GET", f"/api/resource/{encoded_dt}", params=params)
        return res if isinstance(res, list) else []

    def get_doc(self, doctype: str, name: str) -> Dict[str, Any]:
        encoded_dt = urllib.parse.quote(doctype, safe="")
        encoded_name = urllib.parse.quote(name, safe="")
        return self._request("GET", f"/api/resource/{encoded_dt}/{encoded_name}")

    def create_doc(self, doctype: str, payload: Dict[str, Any], submit: bool = False) -> Dict[str, Any]:
        encoded_dt = urllib.parse.quote(doctype, safe="")
        doc = self._request("POST", f"/api/resource/{encoded_dt}", json=payload)
        if submit and doc.get("docstatus", 0) == 0:
            doc = self.update_doc(doctype, doc["name"], {"docstatus": 1})
        return doc

    def update_doc(self, doctype: str, name: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        encoded_dt = urllib.parse.quote(doctype, safe="")
        encoded_name = urllib.parse.quote(name, safe="")
        return self._request("PUT", f"/api/resource/{encoded_dt}/{encoded_name}", json=payload)

    def call_method(self, method_path: str, payload: Optional[Dict[str, Any]] = None) -> Any:
        return self._request("POST", f"/api/method/{method_path}", json=payload or {})


erp = ERPNextClient()
