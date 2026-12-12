const BASE = ''
const STATIC_API_TOKEN = (import.meta as any).env?.VITE_API_AUTH_TOKEN || ''
const SESSION_STORAGE_KEY = 'vt_erpnext_session_token'

export function getSessionToken(): string {
  try {
    return window.localStorage.getItem(SESSION_STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

export function setSessionToken(token: string): void {
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, token)
  } catch {
    // ignore storage quota errors
  }
}

export function clearSessionToken(): void {
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY)
  } catch {
    // ignore
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const baseHeaders: Record<string, string> = {}
  if (!(options?.body instanceof FormData)) {
    baseHeaders['Content-Type'] = 'application/json'
  }
  const activeToken = getSessionToken() || STATIC_API_TOKEN
  if (activeToken) {
    baseHeaders['Authorization'] = `Bearer ${activeToken}`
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

export async function downloadAuthenticatedFile(path: string, fallbackFilename: string): Promise<void> {
  const headers: Record<string, string> = {}
  const activeToken = getSessionToken() || STATIC_API_TOKEN
  if (activeToken) {
    headers['Authorization'] = `Bearer ${activeToken}`
  }
  const res = await fetch(`${BASE}${path}`, { headers })
  if (!res.ok) {
    const raw = await res.text()
    let msg = `HTTP ${res.status}`
    if (raw) {
      try {
        msg = JSON.parse(raw).detail || raw
      } catch {
        msg = raw
      }
    }
    throw new Error(msg)
  }
  const blob = await res.blob()
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fallbackFilename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000)
}

export const api = {
  login: (username: string, password: string) =>
    request<{ token: string } & import('../types').AuthUser>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  getMe: () => request<import('../types').AuthUser>('/api/auth/me'),
  logout: () => request<any>('/api/auth/logout', { method: 'POST' }),

  getDashboard: () => request<import('../types').DashboardData>('/api/dashboard'),
  getSalesInvoices: () =>
    request<{ invoices: import('../types').SalesInvoice[]; aging: any[] }>('/api/invoices/sales?include_schedule=true'),
  getPurchaseInvoices: () =>
    request<{ invoices: import('../types').PurchaseInvoice[] }>('/api/invoices/purchase'),
  getMasterData: () => request<any>('/api/invoices/master-data'),
  createSalesInvoice: (payload: any) =>
    request<any>('/api/invoices/sales', { method: 'POST', body: JSON.stringify(payload) }),
  createPurchaseInvoice: (payload: any) =>
    request<any>('/api/invoices/purchase', { method: 'POST', body: JSON.stringify(payload) }),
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
  deleteReconRule: (ruleName: string) =>
    request<{ deleted: boolean; rules: any[] }>(`/api/policy/reconciliation-rules/${encodeURIComponent(ruleName)}`, {
      method: 'DELETE',
    }),
  getPolicyDocuments: () => request<{ documents: any[] }>('/api/policy/documents'),
  upsertPolicyDocument: (payload: any) =>
    request<{ document: any; documents: any[] }>('/api/policy/documents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  uploadPolicyDocument: (fd: FormData) =>
    request<{ document: any; documents: any[] }>('/api/policy/documents/upload', {
      method: 'POST',
      body: fd,
    }),
  deletePolicyDocument: (docCode: string) =>
    request<{ deleted: boolean; documents: any[] }>(`/api/policy/documents/${encodeURIComponent(docCode)}`, {
      method: 'DELETE',
    }),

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
  submitForApproval: (payload: any) =>
    request<any>('/api/debt-agent/submit-approval', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  rejectApproval: (payload: any) =>
    request<any>('/api/debt-agent/reject-approval', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  approveAndSend: (payload: any) =>
    request<any>('/api/debt-agent/approve-and-send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSystemStatus: () => request<import('../types').SystemStatus>('/api/system/status'),
  updateSystemConfig: (payload: any) =>
    request<import('../types').SystemStatus>('/api/system/config', { method: 'POST', body: JSON.stringify(payload) }),
  runOverdueScanNow: () =>
    request<{ scan: any; scheduler: import('../types').SchedulerStatus }>('/api/system/scheduler/run-now', {
      method: 'POST',
    }),
  syncImapReplies: (limit = 20) =>
    request<any>(`/api/system/imap/sync?limit=${limit}`, { method: 'POST' }),
  testImapConnection: () =>
    request<{ ok: boolean; message: string; total_messages: number; unseen_count: number }>('/api/system/imap/test', {
      method: 'POST',
    }),
  testSmtpConnection: () =>
    request<{ ok: boolean; message: string; mode: string }>('/api/system/smtp/test', {
      method: 'POST',
    }),
  getMailpitMessages: () => request<{ total: number; messages: any[] }>('/api/system/mailpit/messages'),
}
