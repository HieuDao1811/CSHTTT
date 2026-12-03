import { useEffect, useState } from 'react'
import {
  Bot,
  FileText,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  Settings2,
  Sliders,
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

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Tổng quan', badge: '', icon: LayoutDashboard },
  { id: 'invoices', label: 'Hóa đơn AR/AP', badge: 'Giữa kỳ', icon: FileText },
  { id: 'bank', label: 'Đối soát Ngân hàng', badge: 'Giữa kỳ', icon: Landmark },
  { id: 'budgets', label: 'Ngân sách Dự án', badge: 'Giữa kỳ', icon: FolderKanban },
  { id: 'debt-agent', label: 'AI Thu hồi Công nợ', badge: 'Cuối kỳ', icon: Bot },
  { id: 'portal', label: 'Cổng Khách hàng', badge: '2 chiều', icon: UserCheck },
  { id: 'policy', label: 'Chính sách & Rule', badge: 'Custom', icon: Sliders },
  { id: 'system', label: 'Hệ thống & Demo', badge: '', icon: Settings2 },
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

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-900 text-slate-100 md:flex">
        <div className="border-b border-slate-800 px-5 py-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 font-black text-white shadow">
              V
            </div>
            <div>
              <div className="text-sm font-bold leading-tight text-white">VietTech ERP + AI</div>
              <div className="text-[11px] text-slate-400">Financials & Debt Collection</div>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = tab === item.id
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.badge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      active
                        ? 'bg-white/20 text-white'
                        : item.badge === 'Cuối kỳ'
                          ? 'bg-indigo-500/20 text-indigo-300'
                          : item.badge === '2 chiều'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : item.badge === 'Custom'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="border-t border-slate-800 p-4 text-xs text-slate-400">
          <div className="font-semibold text-slate-200">Nguồn chuẩn: Frappe / ERPNext</div>
          <div className="mt-1 space-y-1">
            <a href="http://localhost:8080" target="_blank" rel="noreferrer" className="block text-indigo-300 hover:underline">
              → ERPNext Desk (:8080)
            </a>
            <a href="http://localhost:8025" target="_blank" rel="noreferrer" className="block text-sky-300 hover:underline">
              → Mailpit Inbox (:8025)
            </a>
            <a href="http://localhost:8000/docs" target="_blank" rel="noreferrer" className="block text-emerald-300 hover:underline">
              → AI Agent OpenAPI (:8000)
            </a>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Nav */}
        <header className="flex items-center gap-2 overflow-x-auto border-b border-slate-200 bg-white px-4 py-3 md:hidden">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                tab === item.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-5 md:p-7">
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
