import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, ExternalLink, FolderPlus, PlusCircle, RefreshCw } from 'lucide-react'
import { api } from '../api/client'
import type { ProjectBudgetItem } from '../types'
import { formatVND } from '../utils/format'

export default function ProjectBudgetsPage() {
  const [projects, setProjects] = useState<ProjectBudgetItem[]>([])
  const [summary, setSummary] = useState<any>({})
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)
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
      setNotice(`Lỗi tải ngân sách dự án: ${e.message}`)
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
      setNotice(`Đã tạo Dự án ${res.project} & Phân bổ Ngân sách ${res.budget} (${formatVND(res.total_budget)}) trên ERPNext!`)
      setShowAllocate(false)
      setProjName('')
      load()
    } catch (err: any) {
      setNotice(`Lỗi phân bổ ngân sách: ${err.message}`)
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
      setNotice(`Đã hạch toán Purchase Invoice ${res.purchase_invoice} (${formatVND(res.amount)}) vào dự án ${expenseProject}!`)
      setExpenseProject(null)
      load()
    } catch (err: any) {
      setNotice(`ERPNext kiểm soát ngân sách: ${err.message}`)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Phân bổ & Kiểm soát Ngân sách Dự án (Project Budgets)</h1>
          <p className="text-sm text-slate-500">
            Cấu hình ERPNext Project, Cost Center, Budget Account và theo dõi thực chi (Purchase Invoice) theo thời gian thực
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowAllocate(!showAllocate)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            <FolderPlus className="h-4 w-4" /> Phân bổ Ngân sách Dự án Mới
          </button>
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Tổng ngân sách phân bổ</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{formatVND(summary.total_allocated)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Tổng chi phí thực tế</div>
          <div className="mt-1 text-xl font-bold text-indigo-700">{formatVND(summary.total_actual)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Ngân sách còn lại</div>
          <div className="mt-1 text-xl font-bold text-emerald-700">{formatVND(summary.total_remaining)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Tỷ lệ giải ngân toàn công ty</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{summary.overall_utilization_pct ?? 0}%</div>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-xs font-semibold underline">
            Đóng
          </button>
        </div>
      )}

      {showAllocate && (
        <form onSubmit={handleAllocate} className="rounded-xl border border-indigo-200 bg-white p-5 shadow-sm">
          <h3 className="mb-3 font-semibold text-slate-900">Tạo Dự án & Phân bổ Ngân sách trên ERPNext</h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Tên Dự án</label>
              <input
                type="text"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                placeholder="VD: Nâng cấp Cổng Thanh toán QR"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Ngân sách Hạ tầng Cloud (VND)</label>
              <input
                type="number"
                value={cloudBudget}
                onChange={(e) => setCloudBudget(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Ngân sách Tư vấn/Triển khai (VND)</label>
              <input
                type="number"
                value={consultBudget}
                onChange={(e) => setConsultBudget(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Chính sách vượt ngân sách ERPNext</label>
              <select
                value={actionIfExceeded}
                onChange={(e) => setActionIfExceeded(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="Warn">Warn (Cảnh báo)</option>
                <option value="Stop">Stop (Chặn hạch toán)</option>
              </select>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setShowAllocate(false)} className="rounded-lg border px-4 py-2 text-sm">
              Hủy
            </button>
            <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
              Submit Budget trên ERPNext
            </button>
          </div>
        </form>
      )}

      {expenseProject && (
        <form onSubmit={handleBookExpense} className="rounded-xl border border-amber-200 bg-amber-50/50 p-5">
          <h3 className="font-semibold text-amber-900">Ghi nhận Chi phí (Purchase Invoice) cho Dự án {expenseProject}</h3>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Khoản mục chi phí</label>
              <select
                value={expItem}
                onChange={(e) => setExpItem(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="INFRA-SRV">Cloud Infrastructure Expense</option>
                <option value="SEC-AUDIT">Consulting & Outsourcing Expense</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Số tiền (VND)</label>
              <input
                type="number"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Diễn giải</label>
              <input
                type="text"
                value={expRemarks}
                onChange={(e) => setExpRemarks(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700">
                Hạch toán
              </button>
              <button type="button" onClick={() => setExpenseProject(null)} className="rounded-lg border bg-white px-3 py-2 text-sm">
                Hủy
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Project Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {projects.map((p) => {
          const barColor =
            p.health === 'EXCEEDED' ? 'bg-rose-500' : p.health === 'WARNING' ? 'bg-amber-500' : 'bg-emerald-500'
          return (
            <div key={p.project} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-500">{p.project}</span>
                    {p.health === 'HEALTHY' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> {p.health_label}
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          p.health === 'EXCEEDED' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        <AlertTriangle className="h-3.5 w-3.5" /> {p.health_label}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1 text-lg font-bold text-slate-900">{p.project_name}</h3>
                  <div className="mt-0.5 text-xs text-slate-500">
                    Cost Center: {p.cost_center || 'Main'} · Chính sách vượt mức: <strong>{p.action_if_exceeded}</strong>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setExpenseProject(p.project)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <PlusCircle className="h-3.5 w-3.5" /> Ghi nhận chi phí
                  </button>
                  {p.erpnext_budget_url && (
                    <a
                      href={p.erpnext_budget_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      ERPNext <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>

              <div className="mt-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">
                    Thực chi <strong className="text-slate-900">{formatVND(p.total_actual)}</strong> / {formatVND(p.total_budget)}
                  </span>
                  <span className="font-bold text-slate-900">{p.utilization_pct}%</span>
                </div>
                <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${Math.min(100, p.utilization_pct)}%` }} />
                </div>
                <div className="mt-1.5 flex justify-between text-xs text-slate-500">
                  <span>Còn lại: {formatVND(p.remaining_budget)}</span>
                  <span>Doanh thu dự án đã xuất HĐ: {formatVND(p.revenue_billed)}</span>
                </div>
              </div>

              {/* Per-account breakdown */}
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                {p.accounts.map((acc) => (
                  <div key={acc.account} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                    <span className="font-medium text-slate-700">{acc.account}</span>
                    <span className="text-slate-600">
                      <strong className="text-slate-900">{formatVND(acc.actual_amount)}</strong> / {formatVND(acc.budget_amount)} ({acc.utilization_pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
