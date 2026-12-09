import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderPlus,
  PlusCircle,
  Receipt,
  RefreshCw,
} from 'lucide-react'
import { api } from '../api/client'
import { NoticeBanner, PageHeader } from '../components/UiPrimitives'
import type { ProjectBudgetItem } from '../types'
import { formatVND } from '../utils/format'

type NoticeState = { type: 'ok' | 'err' | 'warn'; text: string } | null

export default function ProjectBudgetsPage() {
  const [projects, setProjects] = useState<ProjectBudgetItem[]>([])
  const [summary, setSummary] = useState<any>({})
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<NoticeState>(null)
  const [showAllocate, setShowAllocate] = useState(false)
  const [expenseProject, setExpenseProject] = useState<string | null>(null)

  // New project budget form
  const [projName, setProjName] = useState('')
  const [cloudBudget, setCloudBudget] = useState('80000000')
  const [consultBudget, setConsultBudget] = useState('60000000')
  const [actionIfExceeded, setActionIfExceeded] = useState('Warn')

  // Expense form
  const [expItem, setExpItem] = useState('INFRA-SRV')
  const [expAmount, setExpAmount] = useState('15000000')
  const [expRemarks, setExpRemarks] = useState('Chi phí mở rộng hạ tầng dự án')

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.getProjectBudgets()
      setProjects(res.projects)
      setSummary(res.summary)
    } catch (e: any) {
      setNotice({ type: 'err', text: `Lỗi tải ngân sách dự án: ${e.message}` })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleAllocate = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await api.allocateProjectBudget({
        project_name: projName,
        cloud_budget: Number(cloudBudget),
        consulting_budget: Number(consultBudget),
        action_if_exceeded: actionIfExceeded,
      })
      setNotice({
        type: 'ok',
        text: `Đã tạo Dự án ${res.project} & Phân bổ Ngân sách ${res.budget} (${formatVND(res.total_budget)}) trên ERPNext!`,
      })
      setShowAllocate(false)
      setProjName('')
      load()
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi phân bổ ngân sách: ${err.message}` })
    }
  }

  const handleBookExpense = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!expenseProject) return
    try {
      const res = await api.bookProjectExpense({
        project: expenseProject,
        supplier: expItem === 'INFRA-SRV' ? 'VietCloud Infrastructure JSC' : 'FPT Security & Audit Services',
        item_code: expItem,
        amount: Number(expAmount),
        remarks: expRemarks,
      })
      setNotice({
        type: 'ok',
        text: `Đã hạch toán Purchase Invoice ${res.purchase_invoice} (${formatVND(res.amount)}) vào dự án ${expenseProject}!`,
      })
      setExpenseProject(null)
      load()
    } catch (err: any) {
      setNotice({ type: 'warn', text: `ERPNext kiểm soát ngân sách: ${err.message}` })
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Phân bổ & Kiểm soát Ngân sách Dự án (Project Budgets)"
        subtitle="Cấu hình ERPNext Project, Cost Center, Budget Account và theo dõi thực chi (Purchase Invoice) theo thời gian thực"
        badge="Ngân sách"
        actions={
          <>
            <button type="button" onClick={() => setShowAllocate(!showAllocate)} className="btn-primary">
              <FolderPlus className="h-4 w-4" aria-hidden="true" /> Phân bổ Ngân sách Dự án Mới
            </button>
            <button type="button" onClick={load} className="btn-secondary" aria-label="Làm mới ngân sách dự án">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </>
        }
      />

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tổng ngân sách phân bổ</div>
          <div className="tabular-nums-strict mt-1.5 text-xl font-extrabold text-slate-900">
            {formatVND(summary.total_allocated)}
          </div>
        </div>
        <div className="surface-card p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Tổng chi phí thực tế</div>
          <div className="tabular-nums-strict mt-1.5 text-xl font-extrabold text-blue-700">
            {formatVND(summary.total_actual)}
          </div>
        </div>
        <div className="surface-card p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Ngân sách còn lại</div>
          <div className="tabular-nums-strict mt-1.5 text-xl font-extrabold text-emerald-700">
            {formatVND(summary.total_remaining)}
          </div>
        </div>
        <div className="surface-card p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tỷ lệ giải ngân toàn công ty</div>
          <div className="tabular-nums-strict mt-1.5 text-xl font-extrabold text-slate-900">
            {summary.overall_utilization_pct ?? 0}%
          </div>
        </div>
      </div>

      {notice && <NoticeBanner type={notice.type} text={notice.text} onClose={() => setNotice(null)} />}

      {/* Allocate New Project Budget Drawer */}
      {showAllocate && (
        <form onSubmit={handleAllocate} className="surface-card border-blue-200 p-6">
          <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3">
            <FolderPlus className="h-5 w-5 text-blue-600" aria-hidden="true" />
            <h3 className="font-bold text-slate-900">Tạo Dự án & Phân bổ Ngân sách trên ERPNext</h3>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Tên Dự án</label>
              <input
                type="text"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                placeholder="VD: Nâng cấp Cổng Thanh toán QR"
                className="input-base"
                required
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Ngân sách Hạ tầng Cloud (VND)</label>
              <input
                type="number"
                value={cloudBudget}
                onChange={(e) => setCloudBudget(e.target.value)}
                className="input-base font-mono"
                required
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Ngân sách Tư vấn / Triển khai (VND)
              </label>
              <input
                type="number"
                value={consultBudget}
                onChange={(e) => setConsultBudget(e.target.value)}
                className="input-base font-mono"
                required
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Chính sách vượt ngân sách</label>
              <select
                value={actionIfExceeded}
                onChange={(e) => setActionIfExceeded(e.target.value)}
                className="input-base"
              >
                <option value="Warn">Warn (Cảnh báo)</option>
                <option value="Stop">Stop (Chặn hạch toán)</option>
              </select>
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setShowAllocate(false)} className="btn-secondary">
              Hủy
            </button>
            <button type="submit" className="btn-primary">
              Submit Budget trên ERPNext
            </button>
          </div>
        </form>
      )}

      {/* Book Expense Drawer */}
      {expenseProject && (
        <form onSubmit={handleBookExpense} className="surface-card border-amber-200 bg-amber-50/40 p-5">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-amber-700" aria-hidden="true" />
            <h3 className="font-bold text-amber-950">
              Ghi nhận Chi phí (Purchase Invoice) cho Dự án <span className="font-mono">{expenseProject}</span>
            </h3>
          </div>
          <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Khoản mục chi phí</label>
              <select value={expItem} onChange={(e) => setExpItem(e.target.value)} className="input-base">
                <option value="INFRA-SRV">Cloud Infrastructure Expense</option>
                <option value="SEC-AUDIT">Consulting & Outsourcing Expense</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Số tiền (VND)</label>
              <input
                type="number"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="input-base font-mono"
                required
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Diễn giải</label>
              <input
                type="text"
                value={expRemarks}
                onChange={(e) => setExpRemarks(e.target.value)}
                className="input-base"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="inline-flex flex-1 cursor-pointer items-center justify-center rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700"
              >
                Hạch toán
              </button>
              <button type="button" onClick={() => setExpenseProject(null)} className="btn-secondary">
                Hủy
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Project Budget Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {projects.map((p) => {
          const barColor =
            p.health === 'EXCEEDED' ? 'bg-rose-500' : p.health === 'WARNING' ? 'bg-amber-500' : 'bg-emerald-500'
          const accentStrip =
            p.health === 'EXCEEDED'
              ? 'border-t-rose-500'
              : p.health === 'WARNING'
                ? 'border-t-amber-500'
                : 'border-t-emerald-500'
          return (
            <article key={p.project} className={`surface-card border-t-[3px] p-6 ${accentStrip}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                      {p.project}
                    </span>
                    {p.health === 'HEALTHY' ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> {p.health_label}
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          p.health === 'EXCEEDED'
                            ? 'border-rose-200 bg-rose-50 text-rose-800'
                            : 'border-amber-200 bg-amber-50 text-amber-900'
                        }`}
                      >
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> {p.health_label}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-2 text-lg font-bold tracking-tight text-slate-900">{p.project_name}</h3>
                  <div className="mt-1 text-xs text-slate-500">
                    Cost Center: <strong className="text-slate-700">{p.cost_center || 'Main'}</strong> · Chính sách vượt mức:{' '}
                    <strong className="text-slate-700">{p.action_if_exceeded}</strong>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setExpenseProject(p.project)}
                    className="btn-secondary px-3 py-1.5 text-xs"
                  >
                    <PlusCircle className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" /> Ghi nhận chi phí
                  </button>
                  {p.erpnext_budget_url && (
                    <a
                      href={p.erpnext_budget_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                    >
                      ERPNext <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>

              {/* Bullet-style Utilization Bar with 80% warning marker */}
              <div className="mt-5">
                <div className="tabular-nums-strict flex items-baseline justify-between text-sm">
                  <span className="text-slate-600">
                    Thực chi <strong className="font-mono text-slate-900">{formatVND(p.total_actual)}</strong> /{' '}
                    <span className="font-mono text-xs">{formatVND(p.total_budget)}</span>
                  </span>
                  <span className="font-mono text-base font-extrabold text-slate-900">{p.utilization_pct}%</span>
                </div>
                <div className="relative mt-2 h-3 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                    style={{ width: `${Math.min(100, p.utilization_pct)}%` }}
                  />
                  {/* 80% warning threshold benchmark line */}
                  <div
                    title="Ngưỡng cảnh báo 80%"
                    aria-hidden="true"
                    className="absolute inset-y-0 left-[80%] w-0.5 bg-slate-900/30"
                  />
                </div>
                <div className="tabular-nums-strict mt-2 flex flex-wrap justify-between gap-2 text-xs text-slate-500">
                  <span>
                    Còn lại: <strong className="text-slate-700">{formatVND(p.remaining_budget)}</strong>
                  </span>
                  <span>
                    Doanh thu đã xuất HĐ: <strong className="text-emerald-700">{formatVND(p.revenue_billed)}</strong>
                  </span>
                </div>
              </div>

              {/* Per-account breakdown */}
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Phân bổ theo tài khoản chi phí
                </div>
                {p.accounts.map((acc) => {
                  const accBar =
                    acc.utilization_pct >= 100
                      ? 'bg-rose-500'
                      : acc.utilization_pct >= 80
                        ? 'bg-amber-500'
                        : 'bg-blue-600'
                  return (
                    <div key={acc.account} className="rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">{acc.account}</span>
                        <span className="tabular-nums-strict font-mono text-slate-600">
                          <strong className="text-slate-900">{formatVND(acc.actual_amount)}</strong> /{' '}
                          {formatVND(acc.budget_amount)} ({acc.utilization_pct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                        <div
                          className={`h-full rounded-full ${accBar}`}
                          style={{ width: `${Math.min(100, acc.utilization_pct)}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
