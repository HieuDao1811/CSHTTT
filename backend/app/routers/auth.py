"""
Real Authentication Router backed directly by Frappe / ERPNext `User` & `Role` DocTypes:
1. `POST /api/auth/login` verifies username + password directly against ERPNext `/api/method/login`
   (Frappe checks PBKDF2-SHA256 hash inside MariaDB `tabUser`; FastAPI never stores passwords).
2. Fetches the user's real `full_name` and `roles` from ERPNext `User` DocType.
3. Issues a stateless HMAC-SHA256 signed Bearer session token (`create_session_token`).
4. `GET /api/auth/me` verifies the Bearer token and returns the authenticated user's profile & permissions.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

import requests
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from ..config import settings
from ..erp_client import erp
from ..security import create_session_token, verify_session_token
from ..services.approval_workflow import APPROVER_ROLES, MAKER_ROLES

router = APIRouter(prefix="/api/auth", tags=["Authentication (ERPNext User)"])


class LoginRequest(BaseModel):
    username: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=1, max_length=128)


def _extract_bearer(authorization: Optional[str]) -> str:
    if not authorization:
        return ""
    if authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return ""


def _build_user_profile(user: str, full_name: str, roles: List[str]) -> Dict[str, Any]:
    role_set = set(roles)
    can_approve = bool(role_set & APPROVER_ROLES)
    can_draft = bool(role_set & MAKER_ROLES)
    if "System Manager" in role_set:
        primary_role = "System Manager"
    elif "Accounts Manager" in role_set:
        primary_role = "Accounts Manager"
    elif "Accounts User" in role_set:
        primary_role = "Accounts User"
    else:
        primary_role = roles[0] if roles else "Guest"

    return {
        "user": user,
        "full_name": full_name or user,
        "primary_role": primary_role,
        "roles": sorted(role_set),
        "permissions": {
            "can_draft": can_draft,
            "can_submit_approval": can_draft,
            "can_approve_and_send": can_approve,
            "can_reject_approval": can_approve,
        },
        "auth_mechanism": "Frappe User Auth (/api/method/login) + HMAC-SHA256 Signed Bearer Token",
    }


def authenticate_against_erpnext(username: str, password: str) -> Dict[str, Any]:
    """Authenticate real credentials directly against ERPNext `/api/method/login`."""
    base_url = settings.erpnext_url.rstrip("/")
    sess = requests.Session()
    sess.headers.update({"Accept": "application/json"})
    try:
        r = sess.post(
            f"{base_url}/api/method/login",
            data={"usr": username.strip(), "pwd": password},
            timeout=15,
        )
    except requests.RequestException as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Không thể kết nối tới ERPNext ({base_url}) để xác thực đăng nhập: {exc}",
        ) from exc

    if r.status_code != 200:
        raise HTTPException(
            status_code=401,
            detail="Sai tên đăng nhập hoặc mật khẩu ERPNext.",
        )

    # Resolve canonical ERPNext User ID & Roles directly from ERPNext `User` DocType
    login_data = r.json() if r.content else {}
    full_name = str(login_data.get("full_name") or username.strip())
    canonical_user = username.strip()

    try:
        logged_r = sess.get(f"{base_url}/api/method/frappe.auth.get_logged_user", timeout=10)
        if logged_r.status_code == 200:
            msg_user = (logged_r.json() or {}).get("message")
            if msg_user:
                canonical_user = str(msg_user)
    except Exception:
        pass

    roles: List[str] = []
    if canonical_user == "Administrator":
        roles = ["System Manager", "Accounts Manager", "Accounts User"]
        full_name = full_name or "Administrator"
    else:
        try:
            user_doc = erp.get_doc("User", canonical_user)
            full_name = str(user_doc.get("full_name") or full_name or canonical_user)
            roles = [row.get("role") for row in (user_doc.get("roles") or []) if row.get("role")]
        except Exception:
            # Fallback: query roles using the user's own authenticated ERPNext session
            try:
                roles_r = sess.get(f"{base_url}/api/method/frappe.core.doctype.user.user.get_roles", timeout=10)
                if roles_r.status_code == 200:
                    roles = list((roles_r.json() or {}).get("message") or [])
            except Exception:
                roles = []

    profile = _build_user_profile(canonical_user, full_name, roles)
    token = create_session_token(
        user=profile["user"],
        full_name=profile["full_name"],
        roles=profile["roles"],
    )
    return {"token": token, **profile}


@router.post("/login")
def api_login(req: LoginRequest):
    return authenticate_against_erpnext(req.username, req.password)


@router.get("/me")
def api_me(authorization: Optional[str] = Header(default=None)):
    token = _extract_bearer(authorization)
    payload = verify_session_token(token)
    if not payload:
        raise HTTPException(
            status_code=401,
            detail="Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại bằng tài khoản ERPNext.",
        )
    return _build_user_profile(
        user=str(payload["sub"]),
        full_name=str(payload.get("name") or payload["sub"]),
        roles=list(payload.get("roles") or []),
    )


@router.post("/logout")
def api_logout():
    return {"ok": True, "message": "Đã đăng xuất phiên làm việc."}
