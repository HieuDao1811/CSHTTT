const BASE = ''
const API_TOKEN = (import.meta as any).env?.VITE_API_AUTH_TOKEN || ''

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const baseHeaders: Record<string, string> = {}
  if (!(options?.body instanceof FormData)) {
    baseHeaders['Content-Type'] = 'application/json'
  }
  if (API_TOKEN) {
    baseHeaders['Authorization'] = `Bearer ${API_TOKEN}`
  }
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: { ...baseHeaders, ...(options?.headers as Record<string, string> | undefined) },
  })
  if (!res.ok) {
    const raw = await res.text()
    let msg = `HTTP ${res.status}`
    if (raw) {
      try {
        const data = JSON.parse(raw)
        msg = data.detail || JSON.stringify(data)
      } catch {
        msg = raw
      }
    } else if (res.status >= 500) {
      msg = `Backend FastAPI (:8000) chưa sẵn sàng hoặc ERPNext đang tắt (HTTP ${res.status}). Vui lòng chạy .\\start.ps1 để khởi động đầy đủ dịch vụ.`
    }
    throw new Error(msg)
  }
  return res.json()
}

export const api = {
  getDashboard: () => request<import('../types').DashboardData>('/api/dashboard'),
  getSalesInvoices: () =>
    request<{ invoices: import('../types').SalesInvoice[]; aging: any[] }>('/api/invoices/sales?include_schedule=true'),
  getPurchaseInvoices: () =>
    request<{ invoices: import('../types').PurchaseInvoice[] }>('/api/invoices/purchase'),
  getMasterData: () => request<any>('/api/invoices/master-data'),
  createSalesInvoice: (payload: any) =>
    request<any>('/api/invoices/sales', { method: 'POST', body: JSON.stringify(payload) }),
  createPayment: (payload: any) =>
    request<any>('/api/invoices/payment', { method: 'POST', body: JSON.stringify(payload) }),

  getBankTransactions: () =>
    request<{ summary: any; transactions: import('../types').BankTransaction[] }>('/api/bank-reconciliation/transactions'),
  loadSampleStatement: (autoReconcile = false) =>
    request<any>(`/api/bank-reconciliation/load-sample?auto_reconcile=${autoReconcile ? 'true' : 'false'}`, {
      method: 'POST',
    }),
  uploadBankStatement: (file: File, autoReconcile = false) => {
    const fd = new FormData()
    fd.append('file', file)
    return request<any>(
      `/api/bank-reconciliation/upload-statement?auto_reconcile=${autoReconcile ? 'true' : 'false'}`,
      { method: 'POST', body: fd },
    )
  },
  uploadBankCsv: (file: File, autoReconcile = false) => {
    const fd = new FormData()
    fd.append('file', file)
    return request<any>(
      `/api/bank-reconciliation/upload-statement?auto_reconcile=${autoReconcile ? 'true' : 'false'}`,
      { method: 'POST', body: fd },
    )
  },
  confirmReconciliation: (payload: any) =>
    request<any>('/api/bank-reconciliation/confirm', { method: 'POST', body: JSON.stringify(payload) }),
  autoReconcile: () =>
    request<any>('/api/bank-reconciliation/auto-reconcile', { method: 'POST' }),
  sendBankWebhook: (payload: any, autoReconcile = true, webhookSecret?: string) =>
    request<any>(
      `/api/bank-reconciliation/webhook?auto_reconcile=${autoReconcile ? 'true' : 'false'}`,
      {
        method: 'POST',
        headers: webhookSecret?.trim() ? { 'X-Webhook-Secret': webhookSecret.trim() } : undefined,
        body: JSON.stringify(payload),
      },
    ),
  getOpenInvoicesForRecon: () =>
    request<{ ar: any[]; ap: any[] }>('/api/bank-reconciliation/open-invoices'),

  getDebtPolicy: () => request<any>('/api/policy/debt-policy'),
  updateDebtPolicy: (payload: any) =>
    request<any>('/api/policy/debt-policy', { method: 'PUT', body: JSON.stringify(payload) }),
  getReconRules: () => request<{ rules: any[] }>('/api/policy/reconciliation-rules'),
  upsertReconRule: (payload: any) =>
    request<any>('/api/policy/reconciliation-rules', { method: 'POST', body: JSON.stringify(payload) }),

  portalCustomers: () => request<{ customers: any[] }>('/api/portal/customers'),
  portalCustomer: (customer: string) => request<any>(`/api/portal/customer/${encodeURIComponent(customer)}`),
  portalInvoice: (invoice: string, token?: string | null) =>
    request<any>(
      `/api/portal/invoice/${encodeURIComponent(invoice)}${token ? `?token=${encodeURIComponent(token)}` : ''}`,
    ),
  portalRespond: (payload: any) =>
    request<any>('/api/portal/respond', { method: 'POST', body: JSON.stringify(payload) }),

  getProjectBudgets: () =>
    request<{ summary: any; projects: import('../types').ProjectBudgetItem[] }>('/api/budgets'),
  allocateProjectBudget: (payload: any) =>
    request<any>('/api/budgets/allocate', { method: 'POST', body: JSON.stringify(payload) }),
  bookProjectExpense: (payload: any) =>
    request<any>('/api/budgets/expense', { method: 'POST', body: JSON.stringify(payload) }),

  getDebtFollowUps: () =>
    request<{ tones: any; summary: any; items: import('../types').DebtFollowUpItem[] }>('/api/debt-agent/follow-ups'),
  getCreditProfiles: () =>
    request<{ profiles: import('../types').CreditProfile[] }>('/api/debt-agent/credit-profiles'),
  scanAndDraftAll: () =>
    request<any>('/api/debt-agent/scan-and-draft-all', { method: 'POST' }),
  draftReminder: (payload: {
    invoice_name: string
    tone_override?: string
    custom_note?: string
    bypass_guardrail?: boolean
  }) =>
    request<any>('/api/debt-agent/draft', { method: 'POST', body: JSON.stringify(payload) }),
  updateGuardrail: (payload: any) =>
    request<any>('/api/debt-agent/guardrail', { method: 'POST', body: JSON.stringify(payload) }),
  approveAndSend: (payload: any) =>
    request<any>('/api/debt-agent/approve-and-send', { method: 'POST', body: JSON.stringify(payload) }),

  getSystemStatus: () => request<import('../types').SystemStatus>('/api/system/status'),
  updateSystemConfig: (payload: any) =>
    request<import('../types').SystemStatus>('/api/system/config', { method: 'POST', body: JSON.stringify(payload) }),
  getMailpitMessages: () => request<{ total: number; messages: any[] }>('/api/system/mailpit/messages'),
}
