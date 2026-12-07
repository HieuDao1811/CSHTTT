import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  Bot,
  Database,
  FileText,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  Mail,
  Settings2,
  ShieldCheck,
  Sliders,
  Terminal,
  UserCheck,
} from 'lucide-react'
import BankReconPage from './pages/BankReconPage'
import CustomerPortalPage from './pages/CustomerPortalPage'
import DashboardPage from './pages/DashboardPage'
import DebtAgentPage from './pages/DebtAgentPage'
import InvoicesPage from './pages/InvoicesPage'
import PolicyConfigPage from './pages/PolicyConfigPage'
import ProjectBudgetsPage from './pages/ProjectBudgetsPage'
import SystemGuidePage from './pages/SystemGuidePage'

interface NavItem {
  id: string
  label: string
  badge: string
  group: 'overview' | 'midterm' | 'final' | 'admin'
  icon: typeof LayoutDashboard
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Tổng quan', badge: '', group: 'overview', icon: LayoutDashboard },
  { id: 'invoices', label: 'Hóa đơn AR/AP', badge: 'Giữa kỳ', group: 'midterm', icon: FileText },
  { id: 'bank', label: 'Đối soát Ngân hàng', badge: 'Giữa kỳ', group: 'midterm', icon: Landmark },
  { id: 'budgets', label: 'Ngân sách Dự án', badge: 'Giữa kỳ', group: 'midterm', icon: FolderKanban },
  { id: 'debt-agent', label: 'AI Thu hồi Công nợ', badge: 'Cuối kỳ', group: 'final', icon: Bot },
  { id: 'portal', label: 'Cổng Khách hàng', badge: '2 chiều', group: 'final', icon: UserCheck },
  { id: 'policy', label: 'Chính sách & Rule', badge: 'Custom', group: 'admin', icon: Sliders },
  { id: 'system', label: 'Hệ thống & Demo', badge: '', group: 'admin', icon: Settings2 },
]

const NAV_GROUPS: { id: NavItem['group']; label: string }[] = [
  { id: 'overview', label: 'Điều hành' },
  { id: 'midterm', label: 'Tài chính · ERPNext' },
  { id: 'final', label: 'AI Agent & Khách hàng' },
  { id: 'admin', label: 'Quản trị Hệ thống' },
]

export default function App() {
  const [tab, setTab] = useState<string>('dashboard')
  const [portalInvoice, setPortalInvoice] = useState<string | null>(null)

  // Deep-link support from Mailpit HTML reminder emails: http://localhost:5173/?portal=ACC-SINV-...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const inv = params.get('portal')
    if (inv) {
      setPortalInvoice(inv)
      setTab('portal')
    }
  }, [])

  const currentNav = NAV_ITEMS.find((n) => n.id === tab) || NAV_ITEMS[0]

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
                                : item.badge === 'Cuối kỳ'
                                  ? 'bg-blue-500/15 text-blue-300 ring-1 ring-inset ring-blue-400/20'
                                  : item.badge === '2 chiều'
                                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/20'
                                    : item.badge === 'Custom'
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
              href="http://localhost:8080"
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
              href="http://localhost:8025"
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
              href="http://localhost:8000/docs"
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
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/90 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              ERPNext v15 · VND
            </span>
            <button
              type="button"
              onClick={() => setTab('debt-agent')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-blue-200/90 bg-blue-50 px-3 py-1 font-semibold text-blue-700 transition hover:bg-blue-100"
            >
              <Bot className="h-3.5 w-3.5" aria-hidden="true" />
              AI Debt Agent
            </button>
          </div>
        </header>

        {/* Mobile Header & Scrollable Nav */}
        <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur-md md:hidden">
          <div className="flex items-center justify-between px-4 py-2.5">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-xs font-extrabold text-white">
                VT
              </div>
              <span className="text-sm font-bold text-slate-900">VietTech ERP + AI</span>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              ERPNext v15
            </span>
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
          {tab === 'debt-agent' && <DebtAgentPage />}
          {tab === 'portal' && <CustomerPortalPage initialInvoice={portalInvoice} />}
          {tab === 'policy' && <PolicyConfigPage />}
          {tab === 'system' && <SystemGuidePage />}
        </main>
      </div>
    </div>
  )
}
