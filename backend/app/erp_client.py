"""
ERPNext / Frappe REST API Client
Single Source of Truth connector: all accounting balances, invoices, bank transactions,
project budgets, Debt Follow Up records, and Reminder Event audit trails live in ERPNext.
"""

from __future__ import annotations

import json
import logging
import threading
import urllib.parse
from typing import Any, Dict, List, Optional

import requests

from .config import settings

logger = logging.getLogger(__name__)


class ERPNextError(Exception):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.message = message


class ERPNextClient:
    def __init__(self) -> None:
        self.base_url = settings.erpnext_url.rstrip("/")
        self._local = threading.local()
        self._auth_lock = threading.Lock()
        self._auth_mode = "token" if (settings.erpnext_api_key and settings.erpnext_api_secret) else "session"
        self._shared_cookies: Dict[str, str] = {}

    def _get_session(self) -> requests.Session:
        sess = getattr(self._local, "session", None)
        if sess is None:
            sess = requests.Session()
            sess.headers.update({"Accept": "application/json"})
            self._local.session = sess
        return sess

    def _apply_auth(self, sess: requests.Session) -> None:
        if self._auth_mode == "token" and settings.erpnext_api_key and settings.erpnext_api_secret:
            sess.headers["Authorization"] = (
                f"token {settings.erpnext_api_key}:{settings.erpnext_api_secret}"
            )
            return
        sess.headers.pop("Authorization", None)
        if self._shared_cookies:
            sess.cookies.update(self._shared_cookies)

    def ensure_auth(self, force_session_login: bool = False) -> None:
        sess = self._get_session()
        if not force_session_login:
            if self._auth_mode == "token" and settings.erpnext_api_key and settings.erpnext_api_secret:
                self._apply_auth(sess)
                return
            if self._shared_cookies:
                self._apply_auth(sess)
                return

        with self._auth_lock:
            # Double-check inside lock to avoid thundering herd logins
            if not force_session_login and self._shared_cookies:
                self._apply_auth(sess)
                return
            login_sess = requests.Session()
            login_sess.headers.update({"Accept": "application/json"})
            try:
                r = login_sess.post(
                    f"{self.base_url}/api/method/login",
                    data={
                        "usr": settings.erpnext_admin_user,
                        "pwd": settings.erpnext_admin_password,
                    },
                    timeout=15,
                )
            except requests.RequestException as exc:
                raise ERPNextError(503, f"Cannot reach ERPNext at {self.base_url}: {exc}") from exc
            if r.status_code >= 400:
                raise ERPNextError(r.status_code, f"ERPNext login failed: {r.text[:300]}")
            self._auth_mode = "session"
            self._shared_cookies = login_sess.cookies.get_dict()
            self._apply_auth(sess)

    def _request(self, method: str, path: str, retry_auth: bool = True, **kwargs) -> Any:
        self.ensure_auth()
        sess = self._get_session()
        url = f"{self.base_url}{path}"
        timeout = kwargs.pop("timeout", 30)
        try:
            r = sess.request(method, url, timeout=timeout, **kwargs)
        except requests.RequestException as exc:
            raise ERPNextError(503, f"Cannot reach ERPNext at {self.base_url}: {exc}") from exc

        if r.status_code in (401, 403) and retry_auth:
            logger.warning("ERPNext auth rejected (%s) on %s %s; refreshing session", r.status_code, method, path)
            self.ensure_auth(force_session_login=True)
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
        limit_start: int = 0,
    ) -> List[Dict[str, Any]]:
        params: Dict[str, Any] = {"limit_page_length": limit}
        if limit_start > 0:
            params["limit_start"] = limit_start
        if filters is not None:
            params["filters"] = json.dumps(filters)
        if fields is not None:
            params["fields"] = json.dumps(fields)
        if order_by:
            params["order_by"] = order_by
        encoded_dt = urllib.parse.quote(doctype, safe="")
        res = self._request("GET", f"/api/resource/{encoded_dt}", params=params)
        return res if isinstance(res, list) else []

    def get_all(
        self,
        doctype: str,
        filters: Any = None,
        fields: Optional[List[str]] = None,
        order_by: Optional[str] = None,
        page_size: int = 200,
        max_records: int = 5000,
    ) -> List[Dict[str, Any]]:
        """Paginated fetch so large datasets are never silently truncated by a fixed limit."""
        rows: List[Dict[str, Any]] = []
        start = 0
        while len(rows) < max_records:
            chunk = self.get_list(
                doctype,
                filters=filters,
                fields=fields,
                order_by=order_by,
                limit=min(page_size, max_records - len(rows)),
                limit_start=start,
            )
            if not chunk:
                break
            rows.extend(chunk)
            if len(chunk) < page_size:
                break
            start += len(chunk)
        return rows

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

    def delete_doc(self, doctype: str, name: str) -> Any:
        encoded_dt = urllib.parse.quote(doctype, safe="")
        encoded_name = urllib.parse.quote(name, safe="")
        return self._request("DELETE", f"/api/resource/{encoded_dt}/{encoded_name}")

    def call_method(self, method_path: str, payload: Optional[Dict[str, Any]] = None) -> Any:
        return self._request("POST", f"/api/method/{method_path}", json=payload or {})

    def upload_private_file(
        self,
        filename: str,
        content: bytes,
        doctype: Optional[str] = None,
        docname: Optional[str] = None,
        is_private: int = 1,
    ) -> Dict[str, Any]:
        """Upload a binary document into Frappe Core DocType `File` (`private/files/`)."""
        self.ensure_auth()
        sess = self._get_session()
        data: Dict[str, Any] = {"is_private": str(1 if is_private else 0)}
        if doctype:
            data["doctype"] = doctype
        if docname:
            data["docname"] = docname
        url = f"{self.base_url}/api/method/upload_file"
        r = sess.post(
            url,
            data=data,
            files={"file": (filename, content)},
            timeout=30,
        )
        if r.status_code in (401, 403):
            self.ensure_auth(force_session_login=True)
            r = sess.post(
                url,
                data=data,
                files={"file": (filename, content)},
                timeout=30,
            )
        if r.status_code >= 400:
            raise ERPNextError(r.status_code, f"Upload Frappe Private File thất bại: {r.text[:300]}")
        body = r.json() if r.content else {}
        return body.get("message") or body

    def download_pdf(
        self,
        doctype: str,
        name: str,
        print_format: Optional[str] = None,
    ) -> bytes:
        """Download an official rendered PDF from Frappe Print Format (`download_pdf`)."""
        self.ensure_auth()
        sess = self._get_session()
        params: Dict[str, Any] = {
            "doctype": doctype,
            "name": name,
            "no_letterhead": 0,
        }
        if print_format:
            params["format"] = print_format
        url = f"{self.base_url}/api/method/frappe.utils.print_format.download_pdf"
        r = sess.get(url, params=params, timeout=30)
        if r.status_code in (401, 403):
            self.ensure_auth(force_session_login=True)
            r = sess.get(url, params=params, timeout=30)
        if r.status_code >= 400:
            raise ERPNextError(r.status_code, f"Không xuất được PDF {doctype} {name}: HTTP {r.status_code}")
        if not r.content or not r.content.startswith(b"%PDF"):
            raise ERPNextError(502, f"ERPNext không trả về dữ liệu PDF hợp lệ cho {doctype} {name}.")
        return r.content


erp = ERPNextClient()
