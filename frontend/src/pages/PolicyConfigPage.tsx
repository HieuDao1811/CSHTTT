import { useEffect, useState } from 'react'
import { ExternalLink, Plus, RefreshCw, Save, ShieldCheck, Sliders } from 'lucide-react'
import { api } from '../api/client'
import { formatVND } from '../utils/format'

export default function PolicyConfigPage() {
  const [policy, setPolicy] = useState<any>(null)
  const [rules, setRules] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  // New rule form
  const [showNewRule, setShowNewRule] = useState(false)
  const [ruleName, setRuleName] = useState('')
  const [direction, setDirection] = useState('IN')
  const [regexPattern, setRegexPattern] = useState('ACC-SINV-\\d{4}-\\d{5}')
  const [minConf, setMinConf] = useState('85')
  const [tolerance, setTolerance] = useState('5000')
  const [autoSubmit, setAutoSubmit] = useState(true)
  const [ruleDesc, setRuleDesc] = useState('')

  const load = async () => {
    setLoading(true)
    try {
      const [p, r] = await Promise.all([api.getDebtPolicy(), api.getReconRules()])
      setPolicy(p)
      setRules(r.rules || [])
    } catch (e: any) {
      setNotice(`Lỗi tải cấu hình từ ERPNext: ${e.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!policy) return
    setSaving(true)
    setNotice(null)
    try {
      const updated = await api.updateDebtPolicy({
        aging_buckets: policy.aging_buckets,
        reminder_cooldown: Number(policy.reminder_cooldown),
        enable_ai_draft: policy.enable_ai_draft ? 1 : 0,
        llm_model: policy.llm_model,
        soft_max_overdue_days: Number(policy.soft_max_overdue_days),
        firm_max_overdue_days: Number(policy.firm_max_overdue_days),
        warning_max_overdue_days: Number(policy.warning_max_overdue_days),
        auto_pause_on_dispute: policy.auto_pause_on_dispute ? 1 : 0,
        auto_pause_on_promise: policy.auto_pause_on_promise ? 1 : 0,
        auto_pause_on_payment_claim: policy.auto_pause_on_payment_claim ? 1 : 0,
      })
      setPolicy(updated)
      setNotice('Đã lưu Single DocType "Debt Policy" trực tiếp lên ERPNext!')
    } catch (err: any) {
      setNotice(`Lỗi lưu Debt Policy: ${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await api.upsertReconRule({
        rule_name: ruleName,
        enabled: 1,
        priority: rules.length * 10 + 10,
        direction,
        regex_pattern: regexPattern,
        min_confidence: Number(minConf),
        tolerance_amount: Number(tolerance),
        auto_submit: autoSubmit ? 1 : 0,
        description: ruleDesc,
      })
      setRules(res.rules || [])
      setShowNewRule(false)
      setRuleName('')
      setRuleDesc('')
      setNotice(`Đã lưu Custom DocType "Reconciliation Rule" (${ruleName}) lên ERPNext!`)
    } catch (err: any) {
      setNotice(`Lỗi tạo Rule: ${err.message}`)
    }
  }

  const toggleRuleField = async (rule: any, field: 'enabled' | 'auto_submit') => {
    try {
      const res = await api.upsertReconRule({
        rule_name: rule.rule_name,
        enabled: field === 'enabled' ? (rule.enabled ? 0 : 1) : rule.enabled,
        priority: rule.priority,
        direction: rule.direction,
        regex_pattern: rule.regex_pattern,
        min_confidence: rule.min_confidence,
        tolerance_amount: rule.tolerance_amount,
        auto_submit: field === 'auto_submit' ? (rule.auto_submit ? 0 : 1) : rule.auto_submit,
        description: rule.description || '',
      })
      setRules(res.rules || [])
      setNotice(`Đã cập nhật ${rule.rule_name} trên ERPNext!`)
    } catch (err: any) {
      setNotice(`Lỗi cập nhật Rule: ${err.message}`)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Chính sách Công nợ & Quy tắc Đối soát (ERPNext Custom DocTypes)</h1>
          <p className="text-sm text-slate-500">
            Cấu hình trực tiếp 2 Custom DocTypes: <strong>Debt Policy (Single DocType)</strong> và <strong>Reconciliation Rule</strong> đồng bộ hai chiều với ERPNext
          </p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Tải lại từ ERPNext
        </button>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-xs font-semibold underline">
            Đóng
          </button>
        </div>
      )}

      {/* Single DocType: Debt Policy */}
      {policy && (
        <form onSubmit={handleSavePolicy} className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-indigo-600" />
              <div>
                <h2 className="text-base font-bold text-slate-900">Debt Policy (Single DocType · Thiết lập chung)</h2>
                <p className="text-xs text-slate-500">Nguồn: {policy.source}</p>
              </div>
            </div>
            <a
              href={policy.erpnext_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
            >
              Mở Debt Policy trên ERPNext <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Nhóm tuổi nợ (aging_buckets)</label>
              <input
                type="text"
                value={policy.aging_buckets}
                onChange={(e) => setPolicy({ ...policy, aging_buckets: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Khoảng nghỉ giữa 2 lần nhắc (ngày)</label>
              <input
                type="number"
                value={policy.reminder_cooldown}
                onChange={(e) => setPolicy({ ...policy, reminder_cooldown: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">LLM Model ưu tiên</label>
              <input
                type="text"
                value={policy.llm_model}
                onChange={(e) => setPolicy({ ...policy, llm_model: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Ngưỡng SOFT tối đa (ngày quá hạn)</label>
              <input
                type="number"
                value={policy.soft_max_overdue_days}
                onChange={(e) => setPolicy({ ...policy, soft_max_overdue_days: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Ngưỡng FIRM tối đa (ngày quá hạn)</label>
              <input
                type="number"
                value={policy.firm_max_overdue_days}
                onChange={(e) => setPolicy({ ...policy, firm_max_overdue_days: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Ngưỡng WARNING tối đa (ngày quá hạn)</label>
              <input
                type="number"
                value={policy.warning_max_overdue_days}
                onChange={(e) => setPolicy({ ...policy, warning_max_overdue_days: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['enable_ai_draft', 'Bật AI Agent soạn thảo thư'],
              ['auto_pause_on_dispute', 'Tự dừng khi có Tranh chấp'],
              ['auto_pause_on_promise', 'Tự dừng khi còn Cam kết trả'],
              ['auto_pause_on_payment_claim', 'Tự dừng khi Khách báo đã CK'],
            ].map(([field, label]) => (
              <label key={field} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(policy[field])}
                  onChange={(e) => setPolicy({ ...policy, [field]: e.target.checked ? 1 : 0 })}
                  className="h-4 w-4 rounded border-slate-300"
                />
                {label}
              </label>
            ))}
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Save className="h-4 w-4" /> {saving ? 'Đang lưu...' : 'Lưu Debt Policy lên ERPNext'}
            </button>
          </div>
        </form>
      )}

      {/* Custom DocType: Reconciliation Rule */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <Sliders className="h-5 w-5 text-sky-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Reconciliation Rule (Quy tắc Đối soát Ngân hàng)</h2>
              <p className="text-xs text-slate-500">
                Điều khiển regex trích xuất mã hóa đơn, độ tin cậy tối thiểu, sai số làm tròn và cho phép tự động hạch toán hàng loạt
              </p>
            </div>
          </div>
          <button
            onClick={() => setShowNewRule(!showNewRule)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700"
          >
            <Plus className="h-4 w-4" /> Thêm Quy tắc Đối soát
          </button>
        </div>

        {showNewRule && (
          <form onSubmit={handleSaveRule} className="mt-4 rounded-xl border border-sky-200 bg-sky-50/50 p-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <input
                type="text"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="Tên Rule (VD: TCB-Fast-Match)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                required
              />
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="IN">IN (Tiền vào - AR)</option>
                <option value="OUT">OUT (Tiền ra - AP)</option>
                <option value="BOTH">BOTH (Cả hai)</option>
              </select>
              <input
                type="text"
                value={regexPattern}
                onChange={(e) => setRegexPattern(e.target.value)}
                placeholder="Regex pattern"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                required
              />
              <input
                type="number"
                value={minConf}
                onChange={(e) => setMinConf(e.target.value)}
                placeholder="Min confidence (%)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <input
                type="number"
                value={tolerance}
                onChange={(e) => setTolerance(e.target.value)}
                placeholder="Sai số cho phép (VND)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input type="checkbox" checked={autoSubmit} onChange={(e) => setAutoSubmit(e.target.checked)} />
                Cho phép Auto-Reconcile hàng loạt
              </label>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <input
                type="text"
                value={ruleDesc}
                onChange={(e) => setRuleDesc(e.target.value)}
                placeholder="Mô tả quy tắc..."
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <button type="submit" className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white">
                Lưu lên ERPNext
              </button>
            </div>
          </form>
        )}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Rule Name</th>
                <th className="px-3 py-2.5">Chiều</th>
                <th className="px-3 py-2.5">Regex Pattern</th>
                <th className="px-3 py-2.5">Min Conf</th>
                <th className="px-3 py-2.5">Sai số</th>
                <th className="px-3 py-2.5">Auto-Submit</th>
                <th className="px-3 py-2.5">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rules.map((r) => (
                <tr key={r.rule_name} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{r.rule_name}</div>
                    <div className="text-xs text-slate-500">{r.description}</div>
                  </td>
                  <td className="px-3 py-3 font-mono text-xs">{r.direction}</td>
                  <td className="px-3 py-3 font-mono text-xs text-indigo-700">{r.regex_pattern}</td>
                  <td className="px-3 py-3 font-semibold">{r.min_confidence}%</td>
                  <td className="px-3 py-3 text-xs">{formatVND(r.tolerance_amount)}</td>
                  <td className="px-3 py-3">
                    <button
                      onClick={() => toggleRuleField(r, 'auto_submit')}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        r.auto_submit ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {r.auto_submit ? 'Auto-Batch: BẬT' : 'Duyệt tay'}
                    </button>
                  </td>
                  <td className="px-3 py-3">
                    <button
                      onClick={() => toggleRuleField(r, 'enabled')}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        r.enabled ? 'bg-indigo-100 text-indigo-800' : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {r.enabled ? 'Đang bật' : 'Đã tắt'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
