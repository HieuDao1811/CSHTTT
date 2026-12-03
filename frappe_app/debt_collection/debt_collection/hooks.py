app_name = "debt_collection"
app_title = "Debt Collection Extension"
app_publisher = "HTTT ERPNext + AI Team"
app_description = "Custom DocTypes (Debt Follow Up, Reminder Event) for ERPNext Automated Debt Collection"
app_email = "ketoan@viettech.vn"
app_license = "MIT"
required_apps = ["erpnext"]

scheduler_events = {
    "daily": [
        # External AI Agent Service polls ERPNext REST API on schedule or via webhook
    ]
}
