"""
Idempotent ERPNext v15 Bootstrap & Demo Data Seeder
Advanced Financials & Automated Debt Collection Platform (Frappe/ERPNext + AI Agent)

Configures:
1. ERPNext Setup Wizard -> VietTech Solutions Co., Ltd (VND, Vietnam)
2. Custom DocTypes matching 02-doctype.svg: `Reminder Event` (Child) & `Debt Follow Up`
3. Chart of Accounts (Bank Account: Vietcombank VND), Payment Terms, Items
4. Projects & Project Budget Allocation
5. B2B Customers (Tier A/B/C/D + Disputed), Suppliers
6. Historical & Overdue Sales Invoices (AR + Payment Schedule), Purchase Invoices (AP), Payment Entries
7. Bank Transactions & Live Vietcombank CSV Statement for Bank Reconciliation demo
8. Initial Debt Follow Up records (Disputed guardrail + Broken Promise history)
"""

import csv
import json
import os
import sys
import time
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional

import requests
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

ERPNEXT_URL = os.getenv("ERPNEXT_URL", "http://localhost:8080").rstrip("/")
ADMIN_USER = os.getenv("ERPNEXT_ADMIN_USER", "Administrator")
ADMIN_PASSWORD = os.getenv("ERPNEXT_ADMIN_PASSWORD", "admin")
COMPANY_NAME = os.getenv("COMPANY_NAME", "VietTech Solutions Co., Ltd")
COMPANY_ABBR = os.getenv("COMPANY_ABBR", "VTS")
CURRENCY = os.getenv("DEFAULT_CURRENCY", "VND")


class ERPSeeder:
    def __init__(self, base_url: str):
        self.base_url = base_url
        self.session = requests.Session()
        self.session.headers.update({"Accept": "application/json"})

    def wait_for_erpnext(self, timeout: int = 240) -> None:
        print(f"[1/10] Waiting for ERPNext at {self.base_url} ...")
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                r = self.session.get(f"{self.base_url}/api/method/ping", timeout=5)
                if r.status_code == 200 and "pong" in r.text:
                    print("      ERPNext is up and responding to /api/method/ping!")
                    return
            except Exception:
                pass
            time.sleep(3)
        raise RuntimeError(f"ERPNext did not become ready within {timeout}s")

    def login(self) -> None:
        r = self.session.post(
            f"{self.base_url}/api/method/login",
            data={"usr": ADMIN_USER, "pwd": ADMIN_PASSWORD},
            timeout=15,
        )
        r.raise_for_status()
        print(f"      Logged into ERPNext as {ADMIN_USER}")

    def req(self, method: str, path: str, **kwargs) -> Any:
        url = f"{self.base_url}{path}"
        r = self.session.request(method, url, timeout=kwargs.pop("timeout", 60), **kwargs)
        if r.status_code >= 400:
            raise RuntimeError(f"{method} {path} -> {r.status_code}: {r.text[:600]}")
        data = r.json()
        return data.get("data", data.get("message", data))

    def exists(self, doctype: str, name: str) -> bool:
        try:
            r = self.session.get(
                f"{self.base_url}/api/resource/{doctype}/{requests.utils.quote(name, safe='')}",
                timeout=15,
            )
            return r.status_code == 200
        except Exception:
            return False

    def get_list(self, doctype: str, filters: Any = None, fields: Optional[List[str]] = None, limit: int = 100) -> List[Dict]:
        params: Dict[str, Any] = {"limit_page_length": limit}
        if filters is not None:
            params["filters"] = json.dumps(filters)
        if fields is not None:
            params["fields"] = json.dumps(fields)
        return self.req("GET", f"/api/resource/{doctype}", params=params)

    def create_doc(self, doctype: str, payload: Dict[str, Any], submit: bool = False) -> Dict[str, Any]:
        doc = self.req("POST", f"/api/resource/{doctype}", json=payload)
        if submit and doc.get("docstatus", 0) == 0:
            name = doc["name"]
            doc = self.req(
                "PUT",
                f"/api/resource/{doctype}/{requests.utils.quote(name, safe='')}",
                json={"docstatus": 1},
            )
        return doc

    def complete_setup_wizard(self) -> None:
        print("[2/10] Checking ERPNext Setup Wizard & Company ...")
        companies = self.get_list("Company", fields=["name", "abbr", "default_currency"])
        if any(c["name"] == COMPANY_NAME for c in companies):
            print(f"      Company '{COMPANY_NAME}' already exists.")
            return

        today = date.today()
        fy_start = f"{today.year}-01-01"
        fy_end = f"{today.year}-12-31"
        args = {
            "language": "en",
            "country": "Vietnam",
            "timezone": "Asia/Ho_Chi_Minh",
            "currency": CURRENCY,
            "full_name": "Nguyen Minh Tuan",
            "email": "ketoan@viettech.vn",
            "password": ADMIN_PASSWORD,
            "company_name": COMPANY_NAME,
            "company_abbr": COMPANY_ABBR,
            "chart_of_accounts": "Standard",
            "fy_start_date": fy_start,
            "fy_end_date": fy_end,
            "setup_demo": 0,
        }
        try:
            self.req(
                "POST",
                "/api/method/frappe.desk.page.setup_wizard.setup_wizard.setup_complete",
                json={"args": args},
                timeout=180,
            )
            print(f"      Setup Wizard completed for '{COMPANY_NAME}' ({CURRENCY})!")
        except Exception as e:
            # Check if company was created despite warning or if setup was already done with another company
            companies = self.get_list("Company", fields=["name"])
            if not any(c["name"] == COMPANY_NAME for c in companies):
                print(f"      Setup wizard notice: {e}. Creating Company directly...")
                self.create_doc(
                    "Company",
                    {
                        "company_name": COMPANY_NAME,
                        "abbr": COMPANY_ABBR,
                        "default_currency": CURRENCY,
                        "country": "Vietnam",
                        "chart_of_accounts": "Standard",
                    },
                )
        # Ensure Fiscal Year covers current year and previous year
        for yr in [today.year - 1, today.year]:
            fy_name = str(yr)
            if not self.exists("Fiscal Year", fy_name):
                try:
                    self.create_doc(
                        "Fiscal Year",
                        {
                            "year": fy_name,
                            "year_start_date": f"{yr}-01-01",
                            "year_end_date": f"{yr}-12-31",
                        },
                    )
                except Exception:
                    pass

    def ensure_api_keys(self) -> None:
        print("[3/10] Generating ERPNext API Key & Secret for AI Backend ...")
        try:
            res = self.req(
                "POST",
                "/api/method/frappe.core.doctype.user.user.generate_keys",
                json={"user": ADMIN_USER},
            )
            user_doc = self.req("GET", f"/api/resource/User/{ADMIN_USER}")
            api_key = user_doc.get("api_key")
            api_secret = res.get("api_secret") if isinstance(res, dict) else None
            if api_key and api_secret:
                env_path = ROOT_DIR / ".env"
                if env_path.exists():
                    lines = env_path.read_text(encoding="utf-8").splitlines()
                    updated = []
                    for line in lines:
                        if line.startswith("ERPNEXT_API_KEY="):
                            updated.append(f"ERPNEXT_API_KEY={api_key}")
                        elif line.startswith("ERPNEXT_API_SECRET="):
                            updated.append(f"ERPNEXT_API_SECRET={api_secret}")
                        else:
                            updated.append(line)
                    env_path.write_text("\n".join(updated) + "\n", encoding="utf-8")
                    print(f"      Saved API credentials to .env (key={api_key[:6]}...)")
        except Exception as e:
            print(f"      API key generation skipped (will use session auth): {e}")

    def install_custom_doctypes(self) -> None:
        print("[4/10] Installing Custom DocTypes (Reminder Event, Debt Follow Up, Debt Policy, Reconciliation Rule) ...")
        base_dt = ROOT_DIR / "frappe_app" / "debt_collection" / "debt_collection" / "doctype"
        doctype_files = [
            base_dt / "reminder_event" / "reminder_event.json",
            base_dt / "debt_follow_up" / "debt_follow_up.json",
            base_dt / "debt_policy" / "debt_policy.json",
            base_dt / "reconciliation_rule" / "reconciliation_rule.json",
            base_dt / "debt_policy_document" / "debt_policy_document.json",
        ]
        for path in doctype_files:
            schema = json.loads(path.read_text(encoding="utf-8"))
            dt_name = schema["name"]
            if self.exists("DocType", dt_name):
                if dt_name == "Reminder Event":
                    try:
                        existing_dt = self.req("GET", f"/api/resource/DocType/{requests.utils.quote(dt_name, safe='')}")
                        fields = existing_dt.get("fields") or []
                        changed = False
                        for f in fields:
                            if f.get("fieldname") == "outcome" and "Skipped - Payment Claimed" not in (f.get("options") or ""):
                                f["options"] = f"{f.get('options', '').rstrip()}\nSkipped - Payment Claimed"
                                changed = True
                        if changed:
                            self.req("PUT", f"/api/resource/DocType/{requests.utils.quote(dt_name, safe='')}", json={"fields": fields})
                            print("      Updated 'Reminder Event' outcome options with 'Skipped - Payment Claimed'.")
                    except Exception as exc:
                        print(f"      Reminder Event schema sync note: {exc}")
                elif dt_name == "Debt Policy":
                    try:
                        existing_dt = self.req("GET", f"/api/resource/DocType/{requests.utils.quote(dt_name, safe='')}")
                        fields = existing_dt.get("fields") or []
                        existing_names = {f.get("fieldname") for f in fields}
                        missing = [f for f in schema.get("fields", []) if f.get("fieldname") not in existing_names]
                        if missing:
                            fields.extend(missing)
                            self.req("PUT", f"/api/resource/DocType/{requests.utils.quote(dt_name, safe='')}", json={"fields": fields})
                            print(f"      Updated 'Debt Policy' schema with {len(missing)} daily Cron fields.")
                    except Exception as exc:
                        print(f"      Debt Policy schema sync note: {exc}")
                print(f"      DocType '{dt_name}' already exists.")
            else:
                self.create_doc("DocType", schema)
                print(f"      Created Custom DocType '{dt_name}' in ERPNext!")

        # Configure Single DocType: Debt Policy
        try:
            self.req(
                "PUT",
                "/api/resource/Debt Policy/Debt Policy",
                json={
                    "aging_buckets": "1-15,16-30,31-60,60+",
                    "reminder_cooldown": 3,
                    "enable_ai_draft": 1,
                    "llm_model": os.getenv("GEMINI_MODEL", "gemini-4-hydrogen"),
                    "soft_max_overdue_days": 14,
                    "firm_max_overdue_days": 30,
                    "warning_max_overdue_days": 60,
                    "auto_pause_on_dispute": 1,
                    "auto_pause_on_promise": 1,
                    "auto_pause_on_payment_claim": 1,
                    "enable_daily_cron": 1,
                    "daily_scan_time": "07:00",
                    "scan_timezone": "Asia/Ho_Chi_Minh",
                },
            )
            print("      Configured Single DocType 'Debt Policy'.")
        except Exception as e:
            print(f"      Debt Policy config note: {e}")

        # Seed default Reconciliation Rules
        default_rules = [
            {
                "rule_name": "VCB-Exact-AR-Invoice",
                "enabled": 1,
                "priority": 10,
                "direction": "IN",
                "regex_pattern": r"ACC-SINV-\d{4}-\d{5}",
                "min_confidence": 85,
                "tolerance_amount": 5000,
                "auto_submit": 1,
                "description": "Khớp tự động tiền vào có mã Sales Invoice ERPNext (VD: ACC-SINV-2026-00004) với sai số <= 5,000 VND.",
            },
            {
                "rule_name": "VCB-Exact-AP-Supplier",
                "enabled": 1,
                "priority": 20,
                "direction": "OUT",
                "regex_pattern": r"ACC-PINV-\d{4}-\d{5}",
                "min_confidence": 85,
                "tolerance_amount": 5000,
                "auto_submit": 1,
                "description": "Khớp tự động tiền chi nhà cung cấp có mã Purchase Invoice ERPNext.",
            },
            {
                "rule_name": "VCB-Customer-Name-Amount",
                "enabled": 1,
                "priority": 30,
                "direction": "IN",
                "regex_pattern": r"(?:CTY|CONG\s*TY|TNHH|CP)\s+[A-Z0-9\s]{4,35}",
                "min_confidence": 60,
                "tolerance_amount": 1000,
                "auto_submit": 0,
                "description": "Gợi ý khớp theo tên khách hàng + đúng số tiền khi sao kê không ghi mã hóa đơn (yêu cầu kế toán xác nhận tay).",
            },
        ]
        for rule in default_rules:
            if not self.exists("Reconciliation Rule", rule["rule_name"]):
                self.create_doc("Reconciliation Rule", rule)
                print(f"      Created Reconciliation Rule: {rule['rule_name']}")

        # Seed default Debt Policy Documents (Dynamic RAG Store on ERPNext)
        sys.path.insert(0, str(ROOT_DIR / "backend"))
        try:
            from app.services.policy_rag import POLICY_DOCUMENTS

            for pdoc in POLICY_DOCUMENTS:
                code = pdoc["doc_id"]
                if not self.exists("Debt Policy Document", code):
                    self.create_doc(
                        "Debt Policy Document",
                        {
                            "doc_code": code,
                            "title": pdoc["title"],
                            "category": pdoc["category"],
                            "enabled": 1,
                            "tones": ",".join(pdoc["tones"]),
                            "keywords": ", ".join(pdoc["keywords"]),
                            "excerpt": pdoc["excerpt"],
                        },
                    )
                    print(f"      Created Debt Policy Document: {code}")
        except Exception as exc:
            print(f"      Debt Policy Document seed note: {exc}")

    def setup_banking_and_items(self) -> Dict[str, str]:
        print("[5/10] Configuring Bank Account (Vietcombank VND), Payment Terms & Items ...")
        # Find parent Bank Accounts group
        bank_parent = f"Bank Accounts - {COMPANY_ABBR}"
        vcb_gl_account = f"Vietcombank VND - {COMPANY_ABBR}"
        if not self.exists("Account", vcb_gl_account):
            self.create_doc(
                "Account",
                {
                    "account_name": "Vietcombank VND",
                    "parent_account": bank_parent,
                    "company": COMPANY_NAME,
                    "account_type": "Bank",
                    "account_currency": CURRENCY,
                },
            )
            print(f"      Created GL Account: {vcb_gl_account}")

        if not self.exists("Bank", "Vietcombank"):
            self.create_doc("Bank", {"bank_name": "Vietcombank", "swift_number": "BFTVVNVX"})

        bank_acc_name = "VCB Corporate VND - Vietcombank"
        if not self.exists("Bank Account", bank_acc_name):
            ba = self.create_doc(
                "Bank Account",
                {
                    "account_name": "VCB Corporate VND",
                    "bank": "Vietcombank",
                    "account": vcb_gl_account,
                    "company": COMPANY_NAME,
                    "is_company_account": 1,
                    "is_default": 1,
                    "bank_account_no": "0011004567890",
                },
            )
            bank_acc_name = ba["name"]
            print(f"      Created Bank Account: {bank_acc_name}")

        # Payment Terms
        for pt_name, credit_days, portion in [
            ("Net 15 Days", 15, 100),
            ("Net 30 Days", 30, 100),
            ("Dot 1 - 50%", 10, 50),
            ("Dot 2 - 50%", 30, 50),
        ]:
            if not self.exists("Payment Term", pt_name):
                self.create_doc(
                    "Payment Term",
                    {
                        "payment_term_name": pt_name,
                        "invoice_portion": portion,
                        "due_date_based_on": "Day(s) after invoice date",
                        "credit_days": credit_days,
                    },
                )

        if not self.exists("Payment Terms Template", "Net 15 Standard"):
            self.create_doc(
                "Payment Terms Template",
                {
                    "template_name": "Net 15 Standard",
                    "terms": [{"payment_term": "Net 15 Days", "invoice_portion": 100, "credit_days": 15}],
                },
            )
        if not self.exists("Payment Terms Template", "Installment 50/50"):
            self.create_doc(
                "Payment Terms Template",
                {
                    "template_name": "Installment 50/50",
                    "terms": [
                        {"payment_term": "Dot 1 - 50%", "invoice_portion": 50, "credit_days": 10},
                        {"payment_term": "Dot 2 - 50%", "invoice_portion": 50, "credit_days": 30},
                    ],
                },
            )

        # Expense accounts for Project Budget Allocation
        indirect_parent = f"Indirect Expenses - {COMPANY_ABBR}"
        expense_accounts = {}
        for acc_label in ["Cloud Infrastructure Expense", "Consulting & Outsourcing Expense"]:
            full_acc = f"{acc_label} - {COMPANY_ABBR}"
            if not self.exists("Account", full_acc):
                self.create_doc(
                    "Account",
                    {
                        "account_name": acc_label,
                        "parent_account": indirect_parent,
                        "company": COMPANY_NAME,
                        "account_type": "Expense Account",
                        "account_currency": CURRENCY,
                    },
                )
            expense_accounts[acc_label] = full_acc

        # Service Items (non-stock for clean accounting)
        items = [
            ("ERP-IMPL", "Trien khai He thong ERPNext Enterprise", "Services", 120_000_000, None),
            ("CLOUD-LIC", "Ban quyen Cloud & Bao tri Dinh ky", "Services", 45_000_000, None),
            ("AI-MODULE", "Tich hop AI Agent Thu hoi Cong no", "Services", 80_000_000, None),
            ("INFRA-SRV", "Dich vu Ha tang Cloud Server", "Services", 28_000_000, expense_accounts["Cloud Infrastructure Expense"]),
            ("SEC-AUDIT", "Dich vu Tu van & Kiem thu Bao mat", "Services", 35_000_000, expense_accounts["Consulting & Outsourcing Expense"]),
        ]
        for code, name, group, rate, exp_acc in items:
            if not self.exists("Item", code):
                item_doc: Dict[str, Any] = {
                    "item_code": code,
                    "item_name": name,
                    "item_group": group,
                    "stock_uom": "Nos",
                    "is_stock_item": 0,
                    "standard_rate": rate,
                }
                if exp_acc:
                    item_doc["item_defaults"] = [{"company": COMPANY_NAME, "expense_account": exp_acc}]
                self.create_doc("Item", item_doc)

        return {
            "bank_gl": vcb_gl_account,
            "bank_account": bank_acc_name,
            "cloud_expense": expense_accounts["Cloud Infrastructure Expense"],
            "consulting_expense": expense_accounts["Consulting & Outsourcing Expense"],
        }

    def setup_projects_and_budgets(self, accounts: Dict[str, str]) -> Dict[str, str]:
        print("[6/10] Configuring Projects, Cost Centers & Project Budget Allocation ...")
        today = date.today()
        fy = str(today.year)
        root_cc = f"{COMPANY_NAME} - {COMPANY_ABBR}"

        project_specs = [
            {
                "key": "erp",
                "project_name": "Trien khai ERP Tai chinh 2026",
                "cc_name": "Du an ERP Tai chinh",
                "cloud_budget": 120_000_000,
                "consulting_budget": 130_000_000,
                "action": "Warn",
            },
            {
                "key": "ai",
                "project_name": "AI Agent Thu hoi Cong no",
                "cc_name": "Du an AI Cong no",
                "cloud_budget": 100_000_000,
                "consulting_budget": 80_000_000,
                "action": "Warn",
            },
            {
                "key": "bank",
                "project_name": "Cong Doi soat Ngan hang Tu dong",
                "cc_name": "Du an Doi soat Ngan hang",
                "cloud_budget": 70_000_000,
                "consulting_budget": 50_000_000,
                "action": "Warn",
            },
        ]

        project_ids: Dict[str, str] = {}
        existing_projects = self.get_list("Project", fields=["name", "project_name"])
        by_name = {p["project_name"]: p["name"] for p in existing_projects}

        for spec in project_specs:
            cc_full = f"{spec['cc_name']} - {COMPANY_ABBR}"
            if not self.exists("Cost Center", cc_full):
                self.create_doc(
                    "Cost Center",
                    {
                        "cost_center_name": spec["cc_name"],
                        "parent_cost_center": root_cc,
                        "company": COMPANY_NAME,
                        "is_group": 0,
                    },
                )

            if spec["project_name"] in by_name:
                proj_id = by_name[spec["project_name"]]
            else:
                proj = self.create_doc(
                    "Project",
                    {
                        "project_name": spec["project_name"],
                        "company": COMPANY_NAME,
                        "cost_center": cc_full,
                        "status": "Open",
                        "expected_start_date": f"{today.year}-01-15",
                        "expected_end_date": f"{today.year}-12-31",
                        "estimated_costing": spec["cloud_budget"] + spec["consulting_budget"],
                    },
                )
                proj_id = proj["name"]
            project_ids[spec["key"]] = proj_id
            project_ids[f"{spec['key']}_cc"] = cc_full

            # Check if Budget already exists for this Project + FY
            existing_budgets = self.get_list(
                "Budget",
                filters={"project": proj_id, "fiscal_year": fy, "docstatus": 1},
                fields=["name"],
            )
            if not existing_budgets:
                self.create_doc(
                    "Budget",
                    {
                        "budget_against": "Project",
                        "company": COMPANY_NAME,
                        "project": proj_id,
                        "fiscal_year": fy,
                        "applicable_on_booking_actual_expenses": 1,
                        "action_if_annual_budget_exceeded": spec["action"],
                        "action_if_accumulated_monthly_budget_exceeded": "Ignore",
                        "accounts": [
                            {"account": accounts["cloud_expense"], "budget_amount": spec["cloud_budget"]},
                            {"account": accounts["consulting_expense"], "budget_amount": spec["consulting_budget"]},
                        ],
                    },
                    submit=True,
                )
                print(f"      Allocated Budget for {proj_id} ({spec['project_name']})")

        return project_ids

    def setup_parties(self) -> None:
        print("[7/10] Creating Vietnamese B2B Customers (6) & Suppliers (3) ...")
        customers = [
            ("Cty CP Cong nghe An Phat", "ketoan@anphat-tech.vn", "0901234501", 300_000_000, "Net 15 Standard"),
            ("Cty TNHH Logistics Minh Phat", "ap@minhphat-logistics.vn", "0901234502", 250_000_000, "Installment 50/50"),
            ("Cty TNHH Thuong mai Hoang Long", "finance@hoanglong-trade.vn", "0901234503", 200_000_000, "Net 15 Standard"),
            ("Cty CP Xay dung Dai Nam", "congno@dainam-cons.vn", "0901234504", 180_000_000, "Net 15 Standard"),
            ("Cty TNHH Thiet bi Y te Tam Duc", "accounting@tamduc-med.vn", "0901234505", 150_000_000, "Net 15 Standard"),
            ("Cty CP Dau tu Hung Thinh Group", "cfo@hungthinh-invest.vn", "0901234506", 180_000_000, "Net 15 Standard"),
        ]
        for cname, email, phone, limit, pt in customers:
            if not self.exists("Customer", cname):
                self.create_doc(
                    "Customer",
                    {
                        "customer_name": cname,
                        "customer_type": "Company",
                        "customer_group": "Commercial",
                        "territory": "Vietnam" if self.exists("Territory", "Vietnam") else "All Territories",
                        "default_currency": CURRENCY,
                        "payment_terms": pt,
                        "credit_limits": [{"company": COMPANY_NAME, "credit_limit": limit}],
                    },
                )
                # Create linked Contact with email so ERPNext stores customer email natively
                contact = self.create_doc(
                    "Contact",
                    {
                        "first_name": f"Ke toan {cname[:20]}",
                        "email_ids": [{"email_id": email, "is_primary": 1}],
                        "phone_nos": [{"phone": phone, "is_primary_phone": 1}],
                        "links": [{"link_doctype": "Customer", "link_name": cname}],
                    },
                )
                self.req(
                    "PUT",
                    f"/api/resource/Customer/{requests.utils.quote(cname, safe='')}",
                    json={"customer_primary_contact": contact["name"]},
                )
            elif cname == "Cty CP Dau tu Hung Thinh Group":
                # Ensure credit limit is 180M so 175M exposure triggers >=90% utilization without blocking submit
                self.req(
                    "PUT",
                    f"/api/resource/Customer/{requests.utils.quote(cname, safe='')}",
                    json={"credit_limits": [{"company": COMPANY_NAME, "credit_limit": 180_000_000}]},
                )

        suppliers = [
            ("VietCloud Infrastructure JSC", "billing@vietcloud.vn"),
            ("FPT Security & Audit Services", "ar@fpt-security.vn"),
            ("VNPT Data Center", "billing@vnpt-dc.vn"),
        ]
        for sname, email in suppliers:
            if not self.exists("Supplier", sname):
                self.create_doc(
                    "Supplier",
                    {
                        "supplier_name": sname,
                        "supplier_type": "Company",
                        "supplier_group": "Services",
                        "default_currency": CURRENCY,
                    },
                )
                self.create_doc(
                    "Contact",
                    {
                        "first_name": f"Billing {sname[:18]}",
                        "email_ids": [{"email_id": email, "is_primary": 1}],
                        "links": [{"link_doctype": "Supplier", "link_name": sname}],
                    },
                )

    def _create_sales_invoice(
        self,
        customer: str,
        item_code: str,
        rate: float,
        posting_date: date,
        due_date: date,
        project: Optional[str] = None,
        cost_center: Optional[str] = None,
        payment_schedule: Optional[List[Dict[str, Any]]] = None,
        remarks: str = "",
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "customer": customer,
            "company": COMPANY_NAME,
            "currency": CURRENCY,
            "set_posting_time": 1,
            "posting_date": posting_date.isoformat(),
            "due_date": due_date.isoformat(),
            "remarks": remarks,
            "items": [
                {
                    "item_code": item_code,
                    "qty": 1,
                    "rate": rate,
                    "cost_center": cost_center,
                }
            ],
        }
        if project:
            payload["project"] = project
        if cost_center:
            payload["cost_center"] = cost_center
        if payment_schedule:
            payload["payment_schedule"] = payment_schedule
        return self.create_doc("Sales Invoice", payload, submit=True)

    def _create_payment(
        self,
        party_type: str,
        party: str,
        payment_type: str,
        amount: float,
        posting_date: date,
        bank_gl: str,
        ref_doctype: str,
        ref_name: str,
        reference_no: str,
    ) -> Dict[str, Any]:
        payload = {
            "payment_type": payment_type,
            "company": COMPANY_NAME,
            "posting_date": posting_date.isoformat(),
            "party_type": party_type,
            "party": party,
            "paid_amount": amount,
            "received_amount": amount,
            "reference_no": reference_no,
            "reference_date": posting_date.isoformat(),
            "references": [
                {
                    "reference_doctype": ref_doctype,
                    "reference_name": ref_name,
                    "allocated_amount": amount,
                }
            ],
        }
        if payment_type == "Receive":
            payload["paid_to"] = bank_gl
        else:
            payload["paid_from"] = bank_gl
        return self.create_doc("Payment Entry", payload, submit=True)

    def seed_transactions(self, accounts: Dict[str, str], projects: Dict[str, str]) -> Dict[str, str]:
        print("[8/10] Seeding Sales Invoices (AR), Purchase Invoices (AP), Payment Entries & History ...")
        existing_si = self.get_list("Sales Invoice", filters={"docstatus": 1}, fields=["name", "customer", "grand_total", "outstanding_amount", "due_date"])
        existing_pi = self.get_list("Purchase Invoice", filters={"docstatus": 1}, fields=["name", "supplier", "grand_total", "outstanding_amount"])

        key_invoices: Dict[str, str] = {}
        today = date.today()

        if len(existing_si) >= 8:
            print(f"      Found {len(existing_si)} existing Sales Invoices, checking missing AR/AP items...")
            for inv in existing_si:
                if inv["customer"] == "Cty CP Cong nghe An Phat" and inv["outstanding_amount"] > 0 and inv["grand_total"] == 45_000_000:
                    key_invoices["INV_AN_PHAT_OVERDUE"] = inv["name"]
                elif inv["customer"] == "Cty TNHH Logistics Minh Phat" and inv["outstanding_amount"] > 0:
                    key_invoices["INV_MINH_PHAT_PARTIAL"] = inv["name"]
                elif inv["customer"] == "Cty TNHH Thuong mai Hoang Long" and inv["outstanding_amount"] > 0:
                    key_invoices["INV_HOANG_LONG"] = inv["name"]
                elif inv["customer"] == "Cty TNHH Thiet bi Y te Tam Duc" and inv["outstanding_amount"] > 0:
                    key_invoices["INV_TAM_DUC_DISPUTED"] = inv["name"]
                elif inv["customer"] == "Cty CP Dau tu Hung Thinh Group" and inv["outstanding_amount"] > 0 and inv["grand_total"] == 115_000_000:
                    key_invoices["INV_HUNG_THINH_1"] = inv["name"]
            # Ensure Hung Thinh 2nd invoice & Current AR An Phat exist
            ht_open = [i for i in existing_si if i["customer"] == "Cty CP Dau tu Hung Thinh Group" and i["outstanding_amount"] > 0]
            if len(ht_open) < 2:
                inv_ht2 = self._create_sales_invoice(
                    "Cty CP Dau tu Hung Thinh Group", "CLOUD-LIC", 60_000_000,
                    today - timedelta(days=48), today - timedelta(days=33),
                    project=projects["erp"], cost_center=projects["erp_cc"],
                    remarks="Hoa don thu 2 qua han 33 ngay",
                )
                key_invoices["INV_HUNG_THINH_2"] = inv_ht2["name"]
            ap_current = [i for i in existing_si if i["customer"] == "Cty CP Cong nghe An Phat" and i["grand_total"] == 85_000_000]
            if not ap_current:
                self._create_sales_invoice(
                    "Cty CP Cong nghe An Phat", "AI-MODULE", 85_000_000,
                    today - timedelta(days=3), today + timedelta(days=12),
                    project=projects["ai"], cost_center=projects["ai_cc"],
                    remarks="Hoa don moi phat hanh chua den han",
                )
            if len(existing_pi) >= 5:
                for pinv in existing_pi:
                    if pinv["supplier"] == "VietCloud Infrastructure JSC" and pinv["outstanding_amount"] > 0:
                        key_invoices["PINV_VIETCLOUD"] = pinv["name"]
                return key_invoices
            else:
                # Fall through to seed Purchase Invoices!
                self._seed_purchase_invoices(accounts, projects, key_invoices)
                return key_invoices

        # --- 1. An Phat (Tier A - Excellent Payer: 3 paid on time, 1 lightly overdue 6 days) ---
        for idx, days_ago in enumerate([120, 90, 55], start=1):
            pdate = today - timedelta(days=days_ago)
            ddate = pdate + timedelta(days=15)
            inv = self._create_sales_invoice(
                "Cty CP Cong nghe An Phat", "CLOUD-LIC", 45_000_000, pdate, ddate,
                project=projects["erp"], cost_center=projects["erp_cc"],
                remarks=f"Thanh toan ban quyen dot {idx} - Khach hang uy tin cao",
            )
            self._create_payment(
                "Customer", "Cty CP Cong nghe An Phat", "Receive", 45_000_000,
                ddate - timedelta(days=2), accounts["bank_gl"], "Sales Invoice", inv["name"],
                f"VCB-HIST-AP-{idx}",
            )
        inv_ap = self._create_sales_invoice(
            "Cty CP Cong nghe An Phat", "CLOUD-LIC", 45_000_000,
            today - timedelta(days=21), today - timedelta(days=6),
            project=projects["erp"], cost_center=projects["erp_cc"],
            remarks="Hoa don ban quyen quy 4 - Moi qua han 6 ngay (Tier A)",
        )
        key_invoices["INV_AN_PHAT_OVERDUE"] = inv_ap["name"]

        # --- 2. Minh Phat Logistics (Tier B: 2 paid on time, 1 partial payment on installment invoice, overdue 19 days) ---
        for idx, days_ago in enumerate([110, 75], start=1):
            pdate = today - timedelta(days=days_ago)
            ddate = pdate + timedelta(days=15)
            inv = self._create_sales_invoice(
                "Cty TNHH Logistics Minh Phat", "CLOUD-LIC", 50_000_000, pdate, ddate,
                project=projects["ai"], cost_center=projects["ai_cc"],
            )
            self._create_payment(
                "Customer", "Cty TNHH Logistics Minh Phat", "Receive", 50_000_000,
                ddate + timedelta(days=1 if idx == 2 else -1), accounts["bank_gl"],
                "Sales Invoice", inv["name"], f"VCB-HIST-MP-{idx}",
            )
        inv_mp_post = today - timedelta(days=49)
        inv_mp_due1 = today - timedelta(days=34)
        inv_mp_due2 = today - timedelta(days=19)
        inv_mp = self._create_sales_invoice(
            "Cty TNHH Logistics Minh Phat", "AI-MODULE", 80_000_000,
            inv_mp_post, inv_mp_due2,
            project=projects["ai"], cost_center=projects["ai_cc"],
            payment_schedule=[
                {"due_date": inv_mp_due1.isoformat(), "invoice_portion": 50, "payment_amount": 40_000_000, "description": "Dot 1 - Nghiem thu thiet ke"},
                {"due_date": inv_mp_due2.isoformat(), "invoice_portion": 50, "payment_amount": 40_000_000, "description": "Dot 2 - Ban giao he thong"},
            ],
            remarks="Da thanh toan mot phan 20tr, con lai 60tr qua han 19 ngay",
        )
        # Partial payment of 20M VND -> leaves 60M outstanding
        self._create_payment(
            "Customer", "Cty TNHH Logistics Minh Phat", "Receive", 20_000_000,
            today - timedelta(days=25), accounts["bank_gl"],
            "Sales Invoice", inv_mp["name"], "VCB-PARTIAL-MP-01",
        )
        key_invoices["INV_MINH_PHAT_PARTIAL"] = inv_mp["name"]

        # --- 3. Hoang Long Trade (Tier B: 1 paid on time, 1 overdue 14 days - matches CSV by customer + amount 55M!) ---
        pdate_hl = today - timedelta(days=80)
        inv_hl_hist = self._create_sales_invoice(
            "Cty TNHH Thuong mai Hoang Long", "CLOUD-LIC", 40_000_000,
            pdate_hl, pdate_hl + timedelta(days=15),
            project=projects["bank"], cost_center=projects["bank_cc"],
        )
        self._create_payment(
            "Customer", "Cty TNHH Thuong mai Hoang Long", "Receive", 40_000_000,
            pdate_hl + timedelta(days=16), accounts["bank_gl"],
            "Sales Invoice", inv_hl_hist["name"], "VCB-HIST-HL-01",
        )
        inv_hl = self._create_sales_invoice(
            "Cty TNHH Thuong mai Hoang Long", "CLOUD-LIC", 55_000_000,
            today - timedelta(days=29), today - timedelta(days=14),
            project=projects["bank"], cost_center=projects["bank_cc"],
            remarks="Hoa don thang 11 - Da co giao dich sao ke cho doi soat",
        )
        key_invoices["INV_HOANG_LONG"] = inv_hl["name"]

        # --- 4. Dai Nam Construction (Tier C: frequent late payer, overdue 38 days -> WARNING) ---
        for idx, days_ago in enumerate([140, 100], start=1):
            pdate = today - timedelta(days=days_ago)
            ddate = pdate + timedelta(days=15)
            inv = self._create_sales_invoice(
                "Cty CP Xay dung Dai Nam", "CLOUD-LIC", 60_000_000, pdate, ddate,
                project=projects["erp"], cost_center=projects["erp_cc"],
            )
            # Paid 26 days late!
            self._create_payment(
                "Customer", "Cty CP Xay dung Dai Nam", "Receive", 60_000_000,
                ddate + timedelta(days=26), accounts["bank_gl"],
                "Sales Invoice", inv["name"], f"VCB-LATE-DN-{idx}",
            )
        inv_dn = self._create_sales_invoice(
            "Cty CP Xay dung Dai Nam", "ERP-IMPL", 120_000_000,
            today - timedelta(days=53), today - timedelta(days=38),
            project=projects["erp"], cost_center=projects["erp_cc"],
            remarks="Qua han 38 ngay - Khach hang thuong xuyen cham thanh toan",
        )
        key_invoices["INV_DAI_NAM"] = inv_dn["name"]

        # --- 5. Tam Duc Medical (Disputed invoice -> AI Guardrail MUST PAUSE!) ---
        inv_td = self._create_sales_invoice(
            "Cty TNHH Thiet bi Y te Tam Duc", "AI-MODULE", 95_000_000,
            today - timedelta(days=37), today - timedelta(days=22),
            project=projects["ai"], cost_center=projects["ai_cc"],
            remarks="Dang tranh chap bien ban nghiem thu - Khong tu dong gui nhac no",
        )
        key_invoices["INV_TAM_DUC_DISPUTED"] = inv_td["name"]

        # --- 6. Hung Thinh Group (Tier D - High Risk: 1 paid 45 days late, 2 unpaid invoices oldest 68 days -> ESCALATED!) ---
        pdate_ht = today - timedelta(days=160)
        inv_ht_hist = self._create_sales_invoice(
            "Cty CP Dau tu Hung Thinh Group", "CLOUD-LIC", 70_000_000,
            pdate_ht, pdate_ht + timedelta(days=15),
            project=projects["erp"], cost_center=projects["erp_cc"],
        )
        self._create_payment(
            "Customer", "Cty CP Dau tu Hung Thinh Group", "Receive", 70_000_000,
            pdate_ht + timedelta(days=60), accounts["bank_gl"],
            "Sales Invoice", inv_ht_hist["name"], "VCB-LATE-HT-01",
        )
        inv_ht1 = self._create_sales_invoice(
            "Cty CP Dau tu Hung Thinh Group", "ERP-IMPL", 115_000_000,
            today - timedelta(days=83), today - timedelta(days=68),
            project=projects["erp"], cost_center=projects["erp_cc"],
            remarks="No xau qua han 68 ngay - Da that hua cam ket thanh toan",
        )
        inv_ht2 = self._create_sales_invoice(
            "Cty CP Dau tu Hung Thinh Group", "CLOUD-LIC", 60_000_000,
            today - timedelta(days=48), today - timedelta(days=33),
            project=projects["erp"], cost_center=projects["erp_cc"],
            remarks="Hoa don thu 2 qua han 33 ngay",
        )
        key_invoices["INV_HUNG_THINH_1"] = inv_ht1["name"]
        key_invoices["INV_HUNG_THINH_2"] = inv_ht2["name"]

        # --- 7. Not-yet-due Sales Invoice (Current AR bucket) ---
        self._create_sales_invoice(
            "Cty CP Cong nghe An Phat", "AI-MODULE", 85_000_000,
            today - timedelta(days=3), today + timedelta(days=12),
            project=projects["ai"], cost_center=projects["ai_cc"],
            remarks="Hoa don moi phat hanh chua den han",
        )

        self._seed_purchase_invoices(accounts, projects, key_invoices)
        return key_invoices

    def _seed_purchase_invoices(self, accounts: Dict[str, str], projects: Dict[str, str], key_invoices: Dict[str, str]) -> None:
        today = date.today()
        # --- 8. Purchase Invoices (AP - Khoan phai tra) booked against Projects for Budget Variance! ---
        ap_specs = [
            # PRJ-ERP (Budget: 120M Cloud + 130M Consulting = 250M; Actual: 85M + 105M = 190M = 76%)
            ("VietCloud Infrastructure JSC", "INFRA-SRV", 85_000_000, projects["erp"], projects["erp_cc"], 35, 10, True, "cloud"),
            ("FPT Security & Audit Services", "SEC-AUDIT", 105_000_000, projects["erp"], projects["erp_cc"], 20, -5, False, "consulting"),
            # PRJ-AI (Budget: 100M Cloud + 80M Consulting = 180M; Actual: 92M + 75M = 167M = 92.8% -> WARNING!)
            ("VietCloud Infrastructure JSC", "INFRA-SRV", 28_000_000, projects["ai"], projects["ai_cc"], 25, 5, False, "cloud_pinv"),
            ("VietCloud Infrastructure JSC", "INFRA-SRV", 64_000_000, projects["ai"], projects["ai_cc"], 50, 20, True, "cloud"),
            ("FPT Security & Audit Services", "SEC-AUDIT", 75_000_000, projects["ai"], projects["ai_cc"], 18, -12, False, "consulting"),
            # PRJ-BANK (Budget: 70M Cloud + 50M Consulting = 120M; Actual: 42M + 20M = 62M = 51.7% -> Healthy)
            ("VNPT Data Center", "INFRA-SRV", 42_000_000, projects["bank"], projects["bank_cc"], 30, 0, True, "cloud"),
            ("FPT Security & Audit Services", "SEC-AUDIT", 20_000_000, projects["bank"], projects["bank_cc"], 12, -18, False, "consulting"),
        ]
        for idx, (supplier, item_code, rate, proj, cc, post_ago, due_ago, is_paid, tag) in enumerate(ap_specs, start=1):
            pdate = today - timedelta(days=post_ago)
            ddate = today - timedelta(days=due_ago)
            exp_acc = accounts["cloud_expense"] if item_code == "INFRA-SRV" else accounts["consulting_expense"]
            pinv = self.create_doc(
                "Purchase Invoice",
                {
                    "supplier": supplier,
                    "company": COMPANY_NAME,
                    "currency": CURRENCY,
                    "set_posting_time": 1,
                    "posting_date": pdate.isoformat(),
                    "due_date": ddate.isoformat(),
                    "project": proj,
                    "cost_center": cc,
                    "items": [
                        {
                            "item_code": item_code,
                            "qty": 1,
                            "rate": rate,
                            "expense_account": exp_acc,
                            "project": proj,
                            "cost_center": cc,
                        }
                    ],
                },
                submit=True,
            )
            if tag == "cloud_pinv":
                key_invoices["PINV_VIETCLOUD"] = pinv["name"]
            if is_paid:
                self._create_payment(
                    "Supplier", supplier, "Pay", rate,
                    pdate + timedelta(days=10), accounts["bank_gl"],
                    "Purchase Invoice", pinv["name"], f"VCB-AP-PAY-{idx}",
                )

    def seed_debt_follow_ups_and_csv(self, accounts: Dict[str, str], key_invoices: Dict[str, str]) -> None:
        print("[9/10] Creating initial Debt Follow Up guardrails & Live Bank Statement CSV ...")
        today = date.today()

        # 1. Tam Duc -> Disputed invoice guardrail
        inv_td = key_invoices.get("INV_TAM_DUC_DISPUTED")
        if inv_td:
            existing = self.get_list("Debt Follow Up", filters={"invoice": inv_td}, fields=["name"])
            if not existing:
                self.create_doc(
                    "Debt Follow Up",
                    {
                        "customer": "Cty TNHH Thiet bi Y te Tam Duc",
                        "invoice": inv_td,
                        "status": "Disputed",
                        "assigned_to": ADMIN_USER,
                        "dispute_reason": "Khach hang yeu cau doi chieu lai bien ban nghiem thu module bao cao kho truoc khi thanh toan.",
                        "credit_score": 68.0,
                        "risk_tier": "B - On dinh",
                        "recommended_tone": "SOFT",
                        "overdue_days": 22,
                        "outstanding_amount": 95_000_000,
                        "last_ai_analysis": "Tam dung nhac no tu dong vi hoa don dang co tranh chap nghiem thu.",
                    },
                )

        # 2. Hung Thinh -> Historical broken promise (promise_date in the past!)
        inv_ht = key_invoices.get("INV_HUNG_THINH_1")
        if inv_ht:
            existing = self.get_list("Debt Follow Up", filters={"invoice": inv_ht}, fields=["name"])
            if not existing:
                self.create_doc(
                    "Debt Follow Up",
                    {
                        "customer": "Cty CP Dau tu Hung Thinh Group",
                        "invoice": inv_ht,
                        "status": "Escalated",
                        "assigned_to": ADMIN_USER,
                        "promise_date": (today - timedelta(days=12)).isoformat(),
                        "credit_score": 28.0,
                        "risk_tier": "D - Rui ro cao",
                        "recommended_tone": "ESCALATED",
                        "overdue_days": 68,
                        "outstanding_amount": 115_000_000,
                        "last_ai_analysis": "Khach hang da qua han cam ket thanh toan 12 ngay va no qua han 68 ngay.",
                    },
                )

        # 3. Generate live Vietcombank CSV with actual ERPNext invoice names
        live_csv = ROOT_DIR / "erpnext_setup" / "sample_statements" / "vietcombank_statement_live.csv"
        inv_ap = key_invoices.get("INV_AN_PHAT_OVERDUE", "ACC-SINV-2026-00004")
        inv_mp = key_invoices.get("INV_MINH_PHAT_PARTIAL", "ACC-SINV-2026-00007")
        pinv_vc = key_invoices.get("PINV_VIETCLOUD", "ACC-PINV-2026-00003")

        rows = [
            {
                "date": (today - timedelta(days=2)).isoformat(),
                "reference_number": f"VCBFT{today.strftime('%y%m%d')}001",
                "description": f"CTY CP CONG NGHE AN PHAT TT HOA DON {inv_ap} BAN QUYEN Q4",
                "deposit": 45_000_000,
                "withdrawal": 0,
                "currency": CURRENCY,
            },
            {
                "date": (today - timedelta(days=1)).isoformat(),
                "reference_number": f"VCBFT{today.strftime('%y%m%d')}002",
                "description": f"MINH PHAT LOGISTICS CHUYEN KHOAN DOT 2 MOT PHAN {inv_mp}",
                "deposit": 30_000_000,
                "withdrawal": 0,
                "currency": CURRENCY,
            },
            {
                "date": (today - timedelta(days=1)).isoformat(),
                "reference_number": f"VCBFT{today.strftime('%y%m%d')}003",
                "description": f"TT HOA DON HA TANG VIETCLOUD {pinv_vc}",
                "deposit": 0,
                "withdrawal": 28_000_000,
                "currency": CURRENCY,
            },
            {
                "date": today.isoformat(),
                "reference_number": f"VCBFT{today.strftime('%y%m%d')}004",
                "description": "CTY TNHH THUONG MAI HOANG LONG CK THANH TOAN CONG NO",
                "deposit": 55_000_000,
                "withdrawal": 0,
                "currency": CURRENCY,
            },
            {
                "date": today.isoformat(),
                "reference_number": f"VCBFT{today.strftime('%y%m%d')}005",
                "description": "CHUYEN KHOAN KHONG RO MA HOA DON REF88321 KHACH LE",
                "deposit": 12_500_000,
                "withdrawal": 0,
                "currency": CURRENCY,
            },
        ]
        with live_csv.open("w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=["date", "reference_number", "description", "deposit", "withdrawal", "currency"])
            writer.writeheader()
            writer.writerows(rows)
        print(f"      Generated live bank statement CSV: {live_csv.name}")

        # Seed 2 initial Bank Transactions directly into ERPNext so Bank Recon page isn't empty on first load
        existing_bt = self.get_list("Bank Transaction", fields=["name", "reference_number"])
        existing_refs = {b.get("reference_number") for b in existing_bt}
        for row in rows[:2]:
            if row["reference_number"] not in existing_refs:
                try:
                    self.create_doc(
                        "Bank Transaction",
                        {
                            "date": row["date"],
                            "bank_account": accounts["bank_account"],
                            "company": COMPANY_NAME,
                            "currency": CURRENCY,
                            "deposit": row["deposit"],
                            "withdrawal": row["withdrawal"],
                            "description": row["description"],
                            "reference_number": row["reference_number"],
                        },
                        submit=True,
                    )
                except Exception as e:
                    print(f"      Note creating initial Bank Transaction {row['reference_number']}: {e}")

    def ensure_rbac_users(self) -> None:
        print("[4b/10] Ensuring real ERPNext RBAC Users (nv@viettech.vn [Accounts User], ql@viettech.vn [Accounts Manager]) ...")
        users_spec = [
            {
                "email": "nv@viettech.vn",
                "first_name": "Nhan vien",
                "last_name": "Cong no",
                "role": "Accounts User",
                "password": os.getenv("DEMO_STAFF_PASSWORD", "VietTech@2026"),
            },
            {
                "email": "ql@viettech.vn",
                "first_name": "Quan ly",
                "last_name": "Cong no",
                "role": "Accounts Manager",
                "password": os.getenv("DEMO_MANAGER_PASSWORD", "VietTech@2026"),
            },
        ]
        for spec in users_spec:
            email = spec["email"]
            roles_payload = [{"role": spec["role"]}]
            if self.exists("User", email):
                try:
                    self.req(
                        "PUT",
                        f"/api/resource/User/{requests.utils.quote(email, safe='')}",
                        json={
                            "enabled": 1,
                            "user_type": "System User",
                            "roles": roles_payload,
                            "new_password": spec["password"],
                        },
                    )
                    print(f"      Verified real ERPNext User '{email}' (Role: {spec['role']}).")
                except Exception as e:
                    print(f"      Note updating User '{email}': {e}")
            else:
                try:
                    self.create_doc(
                        "User",
                        {
                            "email": email,
                            "first_name": spec["first_name"],
                            "last_name": spec["last_name"],
                            "enabled": 1,
                            "user_type": "System User",
                            "send_welcome_email": 0,
                            "new_password": spec["password"],
                            "roles": roles_payload,
                        },
                    )
                    print(f"      Created real ERPNext User '{email}' (Role: {spec['role']}).")
                except Exception as e:
                    print(f"      Note creating User '{email}': {e}")

    def run(self) -> None:
        self.wait_for_erpnext()
        self.login()
        self.complete_setup_wizard()
        self.ensure_api_keys()
        self.install_custom_doctypes()
        self.ensure_rbac_users()
        accounts = self.setup_banking_and_items()
        projects = self.setup_projects_and_budgets(accounts)
        self.setup_parties()
        key_invoices = self.seed_transactions(accounts, projects)
        self.seed_debt_follow_ups_and_csv(accounts, key_invoices)
        print("[10/10] ERPNext v15 Seeding COMPLETE! Key invoices:", json.dumps(key_invoices, indent=2))


if __name__ == "__main__":
    seeder = ERPSeeder(ERPNEXT_URL)
    seeder.run()
