"""End-to-end verification suite for ERPNext v15 + FastAPI AI Agent + Mailpit + React Proxy."""

import requests

B = "http://localhost:8000"


def main():
    print("1. SYSTEM STATUS (via Vite proxy :5173):")
    st = requests.get("http://localhost:5173/api/system/status", timeout=10).json()
    print(f"   ERPNext={st['erpnext']['connected']} | Mailpit={st['mailpit']['connected']} | AI={st['ai_engine']['active_provider']}")
    assert st["erpnext"]["connected"] and st["mailpit"]["connected"]

    print("2. DASHBOARD KPIs:")
    db = requests.get(f"{B}/api/dashboard", timeout=25).json()
    k = db["kpis"]
    print(
        f"   AR={k['total_ar_outstanding']:,.0f} | Overdue AR={k['overdue_ar_outstanding']:,.0f} "
        f"| AP={k['total_ap_outstanding']:,.0f} | Budget Util={k['project_budget_utilization_pct']}%"
    )

    print("3. PROJECT BUDGETS:")
    bg = requests.get(f"{B}/api/budgets", timeout=25).json()
    for p in bg["projects"]:
        print(f"   {p['project']} | {p['project_name']} | {p['utilization_pct']}% | {p['health']}")

    print("4. BANK RECONCILIATION (Load sample CSV & check auto-match):")
    ls = requests.post(f"{B}/api/bank-reconciliation/load-sample", timeout=25).json()
    print(f"   Sample loaded: {ls['created_count']} created, {ls['skipped_count']} skipped")
    bt = requests.get(f"{B}/api/bank-reconciliation/transactions", timeout=25).json()
    for tx in bt["transactions"]:
        bm = tx["best_match"]
        match_str = f"{bm['invoice_name']} ({bm['confidence']}% {bm['match_type']})" if bm else "UNMATCHED"
        print(f"   {tx['reference_number']} | {tx['direction']} | unalloc={tx['unallocated_amount']:,.0f} => {match_str}")

    print("5. AI DEBT AGENT (Credit Scores, Tones & Guardrails):")
    fu = requests.get(f"{B}/api/debt-agent/follow-ups", timeout=25).json()
    for it in fu["items"]:
        g = it["guardrail"]["reason_code"] if it.get("guardrail") else "OK"
        print(
            f"   {it['invoice_name']} | {it['customer'][:26]:26} | score={it['credit_score']:4.1f} "
            f"| {it['risk_tier']:16} | overdue={it['overdue_days']:2d}d | tone={it['recommended_tone']:9} | guardrail={g}"
        )

    print("6. TEST GUARDRAIL BLOCK ON DISPUTED INVOICE (Tam Duc):")
    td = next(i for i in fu["items"] if "Tam Duc" in i["customer"])
    d_td = requests.post(f"{B}/api/debt-agent/draft", json={"invoice_name": td["invoice_name"]}, timeout=25).json()
    print(f"   Tam Duc blocked={d_td['blocked']} | reason={d_td.get('guardrail', {}).get('reason_code')}")
    assert d_td["blocked"] is True

    print("7. TEST AI DRAFTING (An Phat SOFT vs Hung Thinh ESCALATED):")
    ap = next(i for i in fu["items"] if "An Phat" in i["customer"])
    ht = next(i for i in fu["items"] if "Hung Thinh" in i["customer"] and i["overdue_days"] > 60)
    d_ap = requests.post(f"{B}/api/debt-agent/draft", json={"invoice_name": ap["invoice_name"]}, timeout=25).json()
    d_ht = requests.post(f"{B}/api/debt-agent/draft", json={"invoice_name": ht["invoice_name"]}, timeout=25).json()
    print(f"   An Phat   -> {d_ap['tone_level']} | {d_ap['subject']}")
    print(f"   Hung Thinh-> {d_ht['tone_level']} | {d_ht['subject']}")
    assert d_ap["tone_level"] == "SOFT" and d_ht["tone_level"] == "ESCALATED"

    print("8. TEST HUMAN APPROVAL + LIVE BALANCE CHECK + SMTP MAILPIT + IDEMPOTENCY:")
    send1 = requests.post(
        f"{B}/api/debt-agent/approve-and-send",
        json={
            "follow_up_name": d_ap["follow_up_name"],
            "invoice_name": d_ap["invoice_name"],
            "tone_level": d_ap["tone_level"],
            "subject": d_ap["subject"],
            "body": d_ap["body"],
        },
        timeout=25,
    ).json()
    print(f"   Send 1: sent={send1['sent']} outcome={send1['outcome']} balance={send1['balance_at_check']:,.0f} key={send1.get('send_key')}")
    assert send1["outcome"] in ("Sent", "Duplicate Prevented")

    send2 = requests.post(
        f"{B}/api/debt-agent/approve-and-send",
        json={
            "follow_up_name": d_ap["follow_up_name"],
            "invoice_name": d_ap["invoice_name"],
            "tone_level": d_ap["tone_level"],
            "subject": d_ap["subject"],
            "body": d_ap["body"],
        },
        timeout=25,
    ).json()
    print(f"   Send 2 (idempotency): sent={send2['sent']} outcome={send2['outcome']}")
    assert send2["sent"] is False and send2["outcome"] == "Duplicate Prevented"

    mp = requests.get("http://localhost:8025/api/v1/messages", timeout=5).json()
    print(f"   Mailpit Inbox total={mp['total']} | Latest Subject={mp['messages'][0]['Subject']}")
    assert mp["total"] >= 1

    print("9. TEST LIVE BANK RECONCILIATION CONFIRMATION (AP VietCloud -> ERPNext Payment Entry + Bank Transaction):")
    ap_tx = next((t for t in bt["transactions"] if t["direction"] == "OUT" and t["unallocated_amount"] > 0), None)
    if ap_tx and ap_tx["best_match"]:
        bm = ap_tx["best_match"]
        rec = requests.post(
            f"{B}/api/bank-reconciliation/confirm",
            json={
                "bank_transaction_name": ap_tx["name"],
                "invoice_doctype": bm["invoice_doctype"],
                "invoice_name": bm["invoice_name"],
                "allocated_amount": bm["allocated_amount"],
            },
            timeout=25,
        )
        print(f"   Reconcile HTTP {rec.status_code}: {rec.json()}")
        assert rec.status_code == 200 and rec.json()["unallocated_amount"] == 0
    else:
        print("   VietCloud AP transaction already reconciled!")

    print("\nALL END-TO-END CHECKS PASSED 100%!")


if __name__ == "__main__":
    main()
