const BASE = ''

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: options?.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    ...options,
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
  loadSampleStatement: () =>
    request<any>('/api/bank-reconciliation/load-sample', { method: 'POST' }),
  uploadBankCsv: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return request<any>('/api/bank-reconciliation/upload-csv', { method: 'POST', body: fd })
  },
  confirmReconciliation: (payload: any) =>
    request<any>('/api/bank-reconciliation/confirm', { method: 'POST', body: JSON.stringify(payload) }),
  autoReconcile: () =>
    request<any>('/api/bank-reconciliation/auto-reconcile', { method: 'POST' }),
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
  portalInvoice: (invoice: string) => request<any>(`/api/portal/invoice/${encodeURIComponent(invoice)}`),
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
  draftReminder: (payload: { invoice_name: string; tone_override?: string; custom_note?: string }) =>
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
