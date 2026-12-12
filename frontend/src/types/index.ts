export interface DashboardData {
  kpis: {
    total_ar_outstanding: number
    overdue_ar_outstanding: number
    overdue_invoices_count: number
    total_ap_outstanding: number
    overdue_ap_outstanding: number
    unreconciled_bank_count: number
    unreconciled_bank_amount: number
    total_project_budget: number
    total_project_actual: number
    project_budget_utilization_pct: number
    active_follow_ups: number
  }
  management_reports?: {
    cashflow_in: number
    cashflow_out: number
    net_cashflow: number
    collection_rate_pct: number
    reminders_sent_count: number
    promises_count: number
    disputes_count: number
    follow_up_summary: any[]
  }
  ar_aging: { label: string; key: string; amount: number; count: number }[]
  risk_distribution: { tier: string; key: string; count: number }[]
  projects: ProjectBudgetItem[]
  top_debtors: CreditProfile[]
}

export interface SalesInvoice {
  name: string
  customer: string
  posting_date: string
  due_date: string
  grand_total: number
  outstanding_amount: number
  paid_amount: number
  is_partial: boolean
  overdue_days: number
  status: string
  project?: string
  remarks?: string
  portal_token?: string
  erpnext_url: string
  payment_schedule?: { due_date: string; payment_amount: number; invoice_portion: number; description?: string }[]
}

export interface PurchaseInvoice {
  name: string
  supplier: string
  posting_date: string
  due_date: string
  grand_total: number
  outstanding_amount: number
  paid_amount: number
  overdue_days: number
  status: string
  project?: string
  cost_center?: string
  erpnext_url: string
}

export interface BankMatchSuggestion {
  invoice_doctype: string
  invoice_name: string
  party_name: string
  outstanding_amount: number
  due_date: string
  confidence: number
  match_type: string
  allocated_amount: number
  reasons: string[]
  matched_rule?: string | null
  auto_submit_eligible?: boolean
}

export interface BankTransaction {
  name: string
  date: string
  bank_account: string
  deposit: number
  withdrawal: number
  unallocated_amount: number
  allocated_amount: number
  status: string
  description: string
  reference_number: string
  direction: 'IN' | 'OUT'
  recon_category?: 'RECONCILED' | 'EXACT_MATCH' | 'DISCREPANCY_PARTIAL' | 'MISSING_VOUCHER'
  recon_category_label?: string
  suggestions: BankMatchSuggestion[]
  best_match: BankMatchSuggestion | null
  erpnext_url: string
}

export interface ProjectBudgetItem {
  project: string
  project_name: string
  status: string
  cost_center?: string
  budget_name?: string
  fiscal_year: string
  action_if_exceeded: string
  total_budget: number
  total_actual: number
  remaining_budget: number
  utilization_pct: number
  revenue_billed: number
  health: 'HEALTHY' | 'WARNING' | 'EXCEEDED'
  health_label: string
  accounts: {
    account: string
    budget_amount: number
    actual_amount: number
    remaining_amount: number
    utilization_pct: number
  }[]
  erpnext_project_url: string
  erpnext_budget_url?: string | null
}

export interface CreditProfile {
  customer: string
  email: string
  credit_score: number
  risk_tier: string
  tier_label: string
  recommended_tone: string
  on_time_rate: number
  avg_delay_days: number
  max_overdue_days: number
  paid_invoices_count: number
  overdue_invoices_count: number
  total_paid_volume: number
  total_outstanding: number
  overdue_outstanding: number
  credit_limit: number
  credit_utilization_pct: number
  broken_promises: number
  active_disputes: number
  factors: { factor: string; value: string; impact: number }[]
}

export interface ReminderEvent {
  tone_level: string
  subject: string
  draft_body?: string
  ai_rationale?: string
  ai_provider?: string
  approved_by?: string
  approved_at?: string
  checked_at?: string
  balance_at_check?: number
  send_key?: string
  sent_at?: string
  outcome: string
}

export interface DebtFollowUpItem {
  follow_up_name: string
  invoice_name: string
  customer: string
  customer_email: string
  posting_date: string
  due_date: string
  grand_total: number
  paid_amount: number
  outstanding_amount: number
  is_partial: boolean
  overdue_days: number
  payment_schedule?: { due_date: string; payment_amount: number; invoice_portion: number; description?: string }[]
  status: string
  assigned_to?: string
  promise_date?: string | null
  dispute_reason?: string | null
  credit_score: number
  risk_tier: string
  recommended_tone: string
  recommended_tone_label: string
  last_ai_analysis?: string
  guardrail?: { blocked: string; reason_code: string; message: string } | null
  data_quality?: { passed: boolean; issues: string[] }
  rag_citations?: { doc_id: string; title: string; category: string; excerpt: string; relevance_score: number }[]
  credit_profile: CreditProfile
  reminder_events: ReminderEvent[]
  portal_token?: string
  erpnext_follow_up_url: string
  erpnext_invoice_url: string
}

export interface AuthUser {
  user: string
  full_name: string
  primary_role: string
  roles: string[]
  permissions: {
    can_draft: boolean
    can_submit_approval: boolean
    can_approve_and_send: boolean
    can_reject_approval: boolean
  }
  auth_mechanism?: string
}

export interface SchedulerStatus {
  running: boolean
  daily_cron_enabled: boolean
  daily_scan_time: string
  scan_timezone: string
  next_daily_run_at: string | null
  interval_minutes: number
  next_interval_run_at: string | null
  imap_poll_minutes?: number
  imap_poll_active?: boolean
  next_imap_poll_at?: string | null
  last_scan: {
    ran_at: string
    trigger: string
    status: string
    overdue_count?: number
    ready_count?: number
    blocked_count?: number
    summary: string
    error?: string | null
  } | null
}

export interface ImapStatus {
  configured: boolean
  host: string
  port: number
  user: string
  use_ssl: boolean
  folder: string
  poll_interval_minutes?: number
  last_sync: {
    ran_at: string
    trigger?: string
    processed_count: number
    scanned_count: number
    error_count: number
  } | null
}

export interface SmtpStatus {
  host: string
  port: number
  user: string
  password_configured: boolean
  use_tls: boolean
  use_ssl: boolean
  from_email: string
  from_name: string
  reply_to: string
  mode: string
  is_mailpit: boolean
}

export interface SystemStatus {
  erpnext: { connected: boolean; url: string; site: string; company: string; currency: string }
  mailpit: { connected: boolean; ui_url: string; smtp: string; messages_count: number }
  ai_engine: { gemini_configured: boolean; gemini_model: string; active_provider: string }
  auto_scan_interval_minutes: number
  scheduler?: SchedulerStatus
  smtp?: SmtpStatus
  imap?: ImapStatus
  demo_mode?: boolean
  api_auth_enabled?: boolean
  persisted_to_env?: boolean
}
