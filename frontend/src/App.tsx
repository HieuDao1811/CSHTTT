import { useCallback, useEffect, useState } from 'react'
import {
  ArrowUpRight,
  Bot,
  Database,
  FileText,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  LogOut,
  Mail,
  Settings2,
  ShieldCheck,
  Sliders,
  Terminal,
} from 'lucide-react'
import { api, clearSessionToken, getSessionToken } from './api/client'
import type { AuthUser, SystemStatus } from './types'
import BankReconPage from './pages/BankReconPage'
import CustomerPortalPage from './pages/CustomerPortalPage'
import DashboardPage from './pages/DashboardPage'
import DebtAgentPage from './pages/DebtAgentPage'
import InvoicesPage from './pages/InvoicesPage'
import LoginPage from './pages/LoginPage'
import PolicyConfigPage from './pages/PolicyConfigPage'
import ProjectBudgetsPage from './pages/ProjectBudgetsPage'
import SystemGuidePage from './pages/SystemGuidePage'

interface NavItem {
  id: string
  label: string
  badge: string
  group: 'overview' | 'finance' | 'automation' | 'admin'
  icon: typeof LayoutDashboard
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Tổng quan', badge: '', group: 'overview', icon: LayoutDashboard },
  { id: 'invoices', label: 'Hóa đơn AR/AP', badge: '', group: 'finance', icon: FileText },
  { id: 'bank', label: 'Đối soát Ngân hàng', badge: '', group: 'finance', icon: Landmark },
  { id: 'budgets', label: 'Ngân sách Dự án', badge: '', group: 'finance', icon: FolderKanban },
  { id: 'debt-agent', label: 'AI Thu hồi Công nợ', badge: 'AI', group: 'automation', icon: Bot },
  { id: 'policy', label: 'Chính sách & Rule', badge: 'Rules', group: 'admin', icon: Sliders },
  { id: 'system', label: 'Hệ thống & Vận hành', badge: '', group: 'admin', icon: Settings2 },
]

const NAV_GROUPS: { id: NavItem['group']; label: string }[] = [
  { id: 'overview', label: 'Điều hành' },
  { id: 'finance', label: 'Tài chính · ERPNext' },
  { id: 'automation', label: 'AI Agent Công nợ' },
  { id: 'admin', label: 'Quản trị Hệ thống' },
]

const VALID_TABS = new Set(NAV_ITEMS.map((n) => n.id))

function readInitialRoute(): { tab: string; portalInvoice: string | null; portalToken: string | null } {
  const params = new URLSearchParams(window.location.search)
  const inv = params.get('portal')
  const tok = params.get('token')
  if (inv) {
    return { tab: 'portal', portalInvoice: inv, portalToken: tok }
  }
  const urlTab = params.get('tab')
  if (urlTab && VALID_TABS.has(urlTab)) {
    return { tab: urlTab, portalInvoice: null, portalToken: null }
  }
  return { tab: 'dashboard', portalInvoice: null, portalToken: null }
}

export default function App() {
  const initial = readInitialRoute()
  const [tab, setTabState] = useState<string>(initial.tab)
  const [portalInvoice, setPortalInvoice] = useState<string | null>(initial.portalInvoice)
  const [portalToken, setPortalToken] = useState<string | null>(initial.portalToken)
  const [sysStatus, setSysStatus] = useState<SystemStatus | null>(null)
  const [authUser, setAuthUser] = useState<AuthUser | null>(null)
  const [authChecked, setAuthChecked] = useState<boolean>(false)
  const isDirectCustomerPortal = Boolean(portalInvoice)

  useEffect(() => {
    if (isDirectCustomerPortal) {
      setAuthChecked(true)
      return
    }
    const existingToken = getSessionToken()
    if (!existingToken) {
      setAuthUser(null)
      setAuthChecked(true)
      return
    }
    let active = true
    api
      .getMe()
      .then((profile) => {
        if (active) setAuthUser(profile)
      })
      .catch(() => {
        clearSessionToken()
        if (active) setAuthUser(null)
      })
      .finally(() => {
        if (active) setAuthChecked(true)
      })
    return () => {
      active = false
    }
  }, [isDirectCustomerPortal])

  const handleLogout = async () => {
    try {
      await api.logout()
    } catch {
      // ignore network error on logout
    }
    clearSessionToken()
    setAuthUser(null)
  }

  const setTab = useCallback((nextTab: string) => {
    setTabState(nextTab)
    const url = new URL(window.location.href)
    url.searchParams.set('tab', nextTab)
    if (nextTab !== 'portal') {
      url.searchParams.delete('portal')
      url.searchParams.delete('token')
    }
    window.history.pushState({ tab: nextTab }, '', url.toString())
  }, [])

  // Keep browser Back/Forward buttons synchronized with tab state
  useEffect(() => {
    const onPopState = () => {
      const route = readInitialRoute()
      setTabState(route.tab)
      setPortalInvoice(route.portalInvoice)
      setPortalToken(route.portalToken)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  // Live ERPNext connectivity status for top bar badge & ecosystem links
  useEffect(() => {
    let active = true
    const poll = async () => {
      try {
        const st = await api.getSystemStatus()
        if (active) setSysStatus(st)
      } catch {
        if (active) setSysStatus(null)
      }
    }
    poll()
    const id = window.setInterval(poll, 30000)
    return () => {
      active = false
      window.clearInterval(id)
    }
  }, [])

  const erpOnline = sysStatus?.erpnext?.connected === true
  const erpUrl = sysStatus?.erpnext?.url || 'http://localhost:8080'
  const mailpitUrl = sysStatus?.mailpit?.ui_url || 'http://localhost:8025'
  const apiDocsUrl = `${window.location.protocol}//${window.location.hostname}:8000/docs`
  const currency = sysStatus?.erpnext?.currency || 'VND'

  const currentNav = NAV_ITEMS.find((n) => n.id === tab) || NAV_ITEMS[0]

  if (isDirectCustomerPortal) {
    return (
      <div className="min-h-screen bg-[#F4F7FB] p-4 sm:p-6">
        <div className="mx-auto max-w-5xl">
          <CustomerPortalPage initialInvoice={portalInvoice} initialToken={portalToken} />
        </div>
      </div>
    )
  }

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B1220] text-sm font-medium text-slate-300">
        Đang kiểm tra phiên đăng nhập ERPNext...
      </div>
    )
  }

  if (!authUser) {
    return <LoginPage onLoginSuccess={(u) => setAuthUser(u)} />
  }

  return (
    <div className="flex min-h-screen bg-[#F4F7FB] text-slate-900">
      {/* Executive Command Sidebar */}
      <aside
        aria-label="Điều hướng chính"
        className="sticky top-0 hidden h-screen w-[272px] shrink-0 flex-col border-r border-slate-800/80 bg-[#0B1220] text-slate-100 md:flex"
      >
        {/* Brand Header */}
        <div className="relative overflow-hidden border-b border-white/10 px-5 py-5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-blue-600/20 blur-2xl"
          />
          <div className="relative flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 font-extrabold text-white shadow-glow ring-1 ring-white/20">
              VT
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-white">VietTech ERP + AI</div>
              <div className="truncate text-[11px] font-medium text-slate-400">Financials & Debt Control</div>
            </div>
          </div>
        </div>

        {/* Grouped Navigation */}
        <nav className="thin-scrollbar flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {NAV_GROUPS.map((grp) => {
            const groupItems = NAV_ITEMS.filter((i) => i.group === grp.id)
            return (
              <div key={grp.id}>
                <div className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                  {grp.label}
                </div>
                <div className="space-y-0.5">
                  {groupItems.map((item) => {
                    const Icon = item.icon
                    const active = tab === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTab(item.id)}
                        aria-current={active ? 'page' : undefined}
                        className={`group relative flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium transition-all duration-150 ${
                          active
                            ? 'bg-blue-600 text-white shadow-sm ring-1 ring-blue-400/30'
                            : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            className={`h-4 w-4 shrink-0 transition-colors ${
                              active ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.badge && (
                          <span
                            className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              active
                                ? 'bg-white/20 text-white'
                                : item.badge === 'AI'
                                  ? 'bg-blue-500/15 text-blue-300 ring-1 ring-inset ring-blue-400/20'
                                  : item.badge === '2 chiều'
                                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/20'
                                    : item.badge === 'Rules'
                                      ? 'bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-400/20'
                                      : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </nav>

        {/* System Ecosystem Footer */}
        <div className="border-t border-white/10 bg-white/[0.02] p-4">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Database className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>Single Source of Truth</span>
          </div>
          <div className="mt-2.5 space-y-1.5 text-xs">
            <a
              href={erpUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-slate-300 transition hover:bg-white/[0.06] hover:text-white"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
                ERPNext Desk
              </span>
              <span className="flex items-center gap-1 font-mono text-[10px] text-slate-500">
                :8080 <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </span>
            </a>
            <a
              href={mailpitUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-slate-300 transition hover:bg-white/[0.06] hover:text-white"
            >
              <span className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                Mailpit Inbox
              </span>
              <span className="flex items-center gap-1 font-mono text-[10px] text-slate-500">
                :8025 <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </span>
            </a>
            <a
              href={apiDocsUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-slate-300 transition hover:bg-white/[0.06] hover:text-white"
            >
              <span className="flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                AI Agent API
              </span>
              <span className="flex items-center gap-1 font-mono text-[10px] text-slate-500">
                :8000 <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </span>
            </a>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Frosted Top Command Bar (Desktop) */}
        <header className="sticky top-0 z-20 hidden items-center justify-between border-b border-slate-200/80 bg-white/80 px-7 py-3 backdrop-blur-md md:flex">
          <div className="flex items-center gap-2.5 text-sm">
            <span className="font-medium text-slate-400">Control Tower</span>
            <span className="text-slate-300">/</span>
            <span className="font-semibold text-slate-900">{currentNav.label}</span>
            {currentNav.badge && (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                {currentNav.badge}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold ${
                erpOnline
                  ? 'border-emerald-200/90 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200/90 bg-rose-50 text-rose-800'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${erpOnline ? 'bg-emerald-500' : 'bg-rose-500'}`}
                aria-hidden="true"
              />
              {erpOnline ? `ERPNext v15 · ${currency}` : 'ERPNext Offline'}
            </span>
            <button
              type="button"
              onClick={() => setTab('debt-agent')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-blue-200/90 bg-blue-50 px-3 py-1 font-semibold text-blue-700 transition hover:bg-blue-100"
            >
              <Bot className="h-3.5 w-3.5" aria-hidden="true" />
              AI Debt Agent
            </button>
            <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1">
              <span className="font-semibold text-slate-800">{authUser.user}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  authUser.permissions.can_approve_and_send
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-blue-100 text-blue-800'
                }`}
              >
                {authUser.primary_role}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="ml-1 inline-flex cursor-pointer items-center gap-1 text-slate-500 transition hover:text-rose-600"
                title="Đăng xuất để đổi sang tài khoản ERPNext khác"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Đăng xuất
              </button>
            </div>
          </div>
        </header>

        {/* Mobile Header & Scrollable Nav */}
        <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur-md md:hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-xs font-extrabold text-white">
                VT
              </div>
              <span className="text-sm font-bold text-slate-900">VietTech ERP + AI</span>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  erpOnline ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${erpOnline ? 'bg-emerald-500' : 'bg-rose-500'}`}
                  aria-hidden="true"
                />
                {erpOnline ? 'ERPNext' : 'Offline'}
              </span>
              <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 sm:inline">
                {authUser.user}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                title={`Đăng xuất (${authUser.user})`}
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Thoát
              </button>
            </div>
          </div>
          <nav className="thin-scrollbar flex items-center gap-1.5 overflow-x-auto px-4 pb-2.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    active ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.label}
                </button>
              )
            })}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 sm:p-6 lg:p-7">
          {tab === 'dashboard' && <DashboardPage onNavigate={setTab} />}
          {tab === 'invoices' && <InvoicesPage />}
          {tab === 'bank' && <BankReconPage />}
          {tab === 'budgets' && <ProjectBudgetsPage />}
          {tab === 'debt-agent' && <DebtAgentPage currentUser={authUser} />}
          {tab === 'policy' && <PolicyConfigPage currentUser={authUser} />}
          {tab === 'system' && <SystemGuidePage currentUser={authUser} />}
        </main>
      </div>
    </div>
  )
}
