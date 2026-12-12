import { useEffect, useState } from 'react'
import { BookOpen, Clock, ExternalLink, Lock, Pencil, Play, Plus, RefreshCw, Save, ShieldCheck, Sliders, Trash2, Upload } from 'lucide-react'
import { api } from '../api/client'
import { NoticeBanner, PageHeader, ToggleSwitch } from '../components/UiPrimitives'
import type { AuthUser } from '../types'
import { formatVND } from '../utils/format'

type NoticeState = { type: 'ok' | 'err'; text: string } | null

export default function PolicyConfigPage({ currentUser }: { currentUser?: AuthUser }) {
  const canManage = currentUser ? Boolean(currentUser.permissions?.can_approve_and_send) : true
  const [policy, setPolicy] = useState<any>(null)
  const [rules, setRules] = useState<any[]>([])
  const [policyDocs, setPolicyDocs] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [scanningNow, setScanningNow] = useState(false)
  const [notice, setNotice] = useState<NoticeState>(null)

  // New Policy RAG Document form
  const [showNewDoc, setShowNewDoc] = useState(false)
  const [docCode, setDocCode] = useState('')
  const [docTitle, setDocTitle] = useState('')
  const [docCategory, setDocCategory] = useState<'policy' | 'contract' | 'guardrail'>('policy')
  const [docCustomer, setDocCustomer] = useState('')
  const [docTones, setDocTones] = useState('SOFT,FIRM,WARNING,ESCALATED')
  const [docKeywords, setDocKeywords] = useState('')
  const [docExcerpt, setDocExcerpt] = useState('')
  const [docFile, setDocFile] = useState<File | null>(null)
  const [editingDocCode, setEditingDocCode] = useState<string | null>(null)

  // New / Edit rule form
  const [showNewRule, setShowNewRule] = useState(false)
  const [editingRuleName, setEditingRuleName] = useState<string | null>(null)
  const [ruleName, setRuleName] = useState('')
  const [direction, setDirection] = useState('IN')
  const [regexPattern, setRegexPattern] = useState('ACC-SINV-\\d{4}-\\d{5}')
  const [minConf, setMinConf] = useState('85')
  const [tolerance, setTolerance] = useState('5000')
  const [autoSubmit, setAutoSubmit] = useState(true)
  const [ruleDesc, setRuleDesc] = useState('')
  const [rulePriority, setRulePriority] = useState('10')

  const load = async () => {
    setLoading(true)
    try {
      const [p, r, d] = await Promise.all([api.getDebtPolicy(), api.getReconRules(), api.getPolicyDocuments()])
      setPolicy(p)
      setRules(r.rules || [])
      setPolicyDocs(d.documents || [])
    } catch (e: any) {
      setNotice({ type: 'err', text: `Lỗi tải cấu hình từ ERPNext: ${e.message}` })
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
        enable_daily_cron: policy.enable_daily_cron ? 1 : 0,
        daily_scan_time: policy.daily_scan_time || '07:00',
        scan_timezone: policy.scan_timezone || 'Asia/Ho_Chi_Minh',
      })
      setPolicy(updated)
      const cronSummary = updated.enable_daily_cron
        ? ` · Cron hằng ngày lúc ${updated.daily_scan_time} (${updated.scan_timezone})`
        : ' · Cron hằng ngày đang tắt'
      setNotice({ type: 'ok', text: `Đã lưu Single DocType "Debt Policy" lên ERPNext & đồng bộ lịch Cron!${cronSummary}` })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi lưu Debt Policy: ${err.message}` })
    } finally {
      setSaving(false)
    }
  }

  const handleRunScanNow = async () => {
    setScanningNow(true)
    setNotice(null)
    try {
      const res = await api.runOverdueScanNow()
      setNotice({
        type: res.scan.status === 'ok' ? 'ok' : 'err',
        text: res.scan.summary || 'Đã chạy quét tuổi nợ thủ công.',
      })
      const refreshed = await api.getDebtPolicy()
      setPolicy(refreshed)
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi chạy quét tuổi nợ: ${err.message}` })
    } finally {
      setScanningNow(false)
    }
  }

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await api.upsertReconRule({
        rule_name: ruleName,
        enabled: 1,
        priority: editingRuleName ? Number(rulePriority) || 10 : rules.length * 10 + 10,
        direction,
        regex_pattern: regexPattern,
        min_confidence: Number(minConf),
        tolerance_amount: Number(tolerance),
        auto_submit: autoSubmit ? 1 : 0,
        description: ruleDesc,
      })
      setRules(res.rules || [])
      setShowNewRule(false)
      setEditingRuleName(null)
      setRuleName('')
      setRuleDesc('')
      setNotice({ type: 'ok', text: `Đã lưu Custom DocType "Reconciliation Rule" (${ruleName}) lên ERPNext!` })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi lưu Rule: ${err.message}` })
    }
  }

  const handleStartEditRule = (r: any) => {
    setEditingRuleName(r.rule_name)
    setRuleName(r.rule_name)
    setDirection(r.direction || 'IN')
    setRegexPattern(r.regex_pattern || '')
    setMinConf(String(r.min_confidence ?? 85))
    setTolerance(String(r.tolerance_amount ?? 1000))
    setAutoSubmit(Boolean(r.auto_submit))
    setRuleDesc(r.description || '')
    setRulePriority(String(r.priority ?? 10))
    setShowNewRule(true)
  }

  const handleDeleteRule = async (nameToDel: string) => {
    if (!window.confirm(`Xác nhận xóa quy tắc đối soát "${nameToDel}" khỏi ERPNext?`)) return
    try {
      const res = await api.deleteReconRule(nameToDel)
      setRules(res.rules || [])
      setNotice({ type: 'ok', text: `Đã xóa quy tắc đối soát "${nameToDel}" khỏi ERPNext.` })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi xóa Rule: ${err.message}` })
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
      setNotice({ type: 'ok', text: `Đã cập nhật ${rule.rule_name} trên ERPNext!` })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi cập nhật Rule: ${err.message}` })
    }
  }

  const handleSavePolicyDoc = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      let res: { document: any; documents: any[] }
      if (docFile) {
        const fd = new FormData()
        fd.append('file', docFile)
        fd.append('doc_code', docCode.trim())
        fd.append('title', docTitle.trim())
        fd.append('category', docCategory)
        fd.append('tones', docTones.trim())
        fd.append('keywords', docKeywords.trim())
        fd.append('customer', docCustomer.trim())
        res = await api.uploadPolicyDocument(fd)
      } else {
        res = await api.upsertPolicyDocument({
          doc_code: docCode.trim(),
          title: docTitle.trim(),
          category: docCategory,
          enabled: 1,
          customer: docCustomer.trim(),
          tones: docTones.trim(),
          keywords: docKeywords.trim(),
          excerpt: docExcerpt.trim(),
        })
      }
      setPolicyDocs(res.documents || [])
      setShowNewDoc(false)
      setEditingDocCode(null)
      setDocCode('')
      setDocTitle('')
      setDocCustomer('')
      setDocKeywords('')
      setDocExcerpt('')
      setDocFile(null)
      setNotice({ type: 'ok', text: `Đã lưu tài liệu RAG "${res.document.doc_code}" trực tiếp vào ERPNext Debt Policy Document!` })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi lưu tài liệu RAG: ${err.message}` })
    }
  }

  const handleStartEditDoc = (d: any) => {
    const code = d.doc_code || d.doc_id || ''
    setEditingDocCode(code)
    setDocCode(code)
    setDocTitle(d.title || '')
    setDocCategory((d.category as any) || 'policy')
    setDocCustomer(d.customer || '')
    setDocTones(Array.isArray(d.tones) ? d.tones.join(',') : d.tones || 'SOFT,FIRM,WARNING,ESCALATED')
    setDocKeywords(d.keywords_raw || (Array.isArray(d.keywords) ? d.keywords.join(', ') : ''))
    setDocExcerpt(d.excerpt || '')
    setDocFile(null)
    setShowNewDoc(true)
  }

  const handleToggleDocEnabled = async (doc: any) => {
    try {
      const res = await api.upsertPolicyDocument({
        doc_code: doc.doc_code,
        title: doc.title,
        category: doc.category,
        enabled: doc.enabled ? 0 : 1,
        customer: doc.customer || '',
        tones: Array.isArray(doc.tones) ? doc.tones.join(',') : doc.tones || 'SOFT,FIRM,WARNING,ESCALATED',
        keywords: doc.keywords_raw || (Array.isArray(doc.keywords) ? doc.keywords.join(', ') : ''),
        excerpt: doc.excerpt,
      })
      setPolicyDocs(res.documents || [])
      setNotice({ type: 'ok', text: `Đã cập nhật trạng thái tài liệu ${doc.doc_code} trên ERPNext.` })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi cập nhật tài liệu: ${err.message}` })
    }
  }

  const handleDeletePolicyDoc = async (docCodeToDel: string) => {
    if (!window.confirm(`Xác nhận xóa tài liệu RAG "${docCodeToDel}" khỏi ERPNext?`)) return
    try {
      const res = await api.deletePolicyDocument(docCodeToDel)
      setPolicyDocs(res.documents || [])
      setNotice({ type: 'ok', text: `Đã xóa tài liệu "${docCodeToDel}" khỏi ERPNext.` })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi xóa tài liệu: ${err.message}` })
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Chính sách Công nợ, Quy tắc Đối soát & Kho RAG"
        subtitle="Cấu hình trực tiếp 3 Custom DocTypes: Debt Policy (Single DocType), Reconciliation Rule và Debt Policy Document (RAG động) đồng bộ hai chiều với ERPNext"
        badge="3 Custom DocTypes"
        actions={
          <button type="button" onClick={load} className="btn-secondary text-xs">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Tải lại từ ERPNext
          </button>
        }
      />

      {!canManage && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <strong>Chế độ chỉ xem (RBAC — {currentUser?.primary_role}):</strong> Tài khoản <code className="font-mono">{currentUser?.user}</code> chỉ được xem chính sách, quy tắc đối soát và kho tài liệu RAG. Để chỉnh sửa, vui lòng đăng nhập tài khoản Quản lý (<code className="font-mono">ql@viettech.vn</code> · Accounts Manager).
          </div>
        </div>
      )}

      {notice && <NoticeBanner type={notice.type} text={notice.text} onClose={() => setNotice(null)} />}

      {/* Single DocType: Debt Policy */}
      {policy && (
        <form onSubmit={handleSavePolicy} className="surface-card p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900">Debt Policy (Single DocType · Thiết lập chung)</h2>
                <p className="text-xs text-slate-500">Nguồn đồng bộ: {policy.source}</p>
              </div>
            </div>
            <a
              href={policy.erpnext_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
            >
              Mở Debt Policy trên ERPNext <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>

          {/* Escalation Ladder Visual Preview */}
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-sky-200/90 bg-sky-50/60 px-3.5 py-2.5">
              <div className="text-[11px] font-bold uppercase text-sky-800">Cấp 1 · SOFT</div>
              <div className="tabular-nums-strict mt-0.5 font-mono text-sm font-extrabold text-sky-950">
                1 – {policy.soft_max_overdue_days} ngày
              </div>
            </div>
            <div className="rounded-xl border border-blue-200/90 bg-blue-50/60 px-3.5 py-2.5">
              <div className="text-[11px] font-bold uppercase text-blue-800">Cấp 2 · FIRM</div>
              <div className="tabular-nums-strict mt-0.5 font-mono text-sm font-extrabold text-blue-950">
                {Number(policy.soft_max_overdue_days) + 1} – {policy.firm_max_overdue_days} ngày
              </div>
            </div>
            <div className="rounded-xl border border-amber-200/90 bg-amber-50/60 px-3.5 py-2.5">
              <div className="text-[11px] font-bold uppercase text-amber-900">Cấp 3 · WARNING</div>
              <div className="tabular-nums-strict mt-0.5 font-mono text-sm font-extrabold text-amber-950">
                {Number(policy.firm_max_overdue_days) + 1} – {policy.warning_max_overdue_days} ngày
              </div>
            </div>
            <div className="rounded-xl border border-rose-200/90 bg-rose-50/60 px-3.5 py-2.5">
              <div className="text-[11px] font-bold uppercase text-rose-800">Cấp 4 · ESCALATED</div>
              <div className="tabular-nums-strict mt-0.5 font-mono text-sm font-extrabold text-rose-950">
                &gt; {policy.warning_max_overdue_days} ngày
              </div>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Nhóm tuổi nợ (aging_buckets)</label>
              <input
                type="text"
                value={policy.aging_buckets}
                onChange={(e) => setPolicy({ ...policy, aging_buckets: e.target.value })}
                className="input-base font-mono"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Khoảng nghỉ giữa 2 lần nhắc (ngày)
              </label>
              <input
                type="number"
                value={policy.reminder_cooldown}
                onChange={(e) => setPolicy({ ...policy, reminder_cooldown: e.target.value })}
                className="input-base font-mono"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">LLM Model ưu tiên</label>
              <input
                type="text"
                value={policy.llm_model}
                onChange={(e) => setPolicy({ ...policy, llm_model: e.target.value })}
                className="input-base font-mono"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Ngưỡng SOFT tối đa (ngày quá hạn)
              </label>
              <input
                type="number"
                value={policy.soft_max_overdue_days}
                onChange={(e) => setPolicy({ ...policy, soft_max_overdue_days: e.target.value })}
                className="input-base font-mono"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Ngưỡng FIRM tối đa (ngày quá hạn)
              </label>
              <input
                type="number"
                value={policy.firm_max_overdue_days}
                onChange={(e) => setPolicy({ ...policy, firm_max_overdue_days: e.target.value })}
                className="input-base font-mono"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Ngưỡng WARNING tối đa (ngày quá hạn)
              </label>
              <input
                type="number"
                value={policy.warning_max_overdue_days}
                onChange={(e) => setPolicy({ ...policy, warning_max_overdue_days: e.target.value })}
                className="input-base font-mono"
              />
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['enable_ai_draft', 'Bật AI Agent soạn thảo thư'],
              ['auto_pause_on_dispute', 'Tự dừng khi có Tranh chấp'],
              ['auto_pause_on_promise', 'Tự dừng khi còn Cam kết trả'],
              ['auto_pause_on_payment_claim', 'Tự dừng khi Khách báo đã CK'],
            ].map(([field, label]) => (
              <ToggleSwitch
                key={field}
                checked={Boolean(policy[field])}
                onChange={(next) => setPolicy({ ...policy, [field]: next ? 1 : 0 })}
                label={label}
              />
            ))}
          </div>

          {/* Persistent Daily Cron Schedule Section */}
          <div className="mt-5 rounded-xl border border-emerald-200/90 bg-emerald-50/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Lịch Cron Quét Tuổi nợ Hằng ngày (Lưu bền trên ERPNext Debt Policy)
                  </h3>
                  <p className="text-xs text-slate-600">
                    Tự động chạy đúng giờ cố định mỗi ngày để đồng bộ hóa đơn quá hạn vào Debt Follow Up — không bị mất khi khởi động lại server.
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={Boolean(policy.enable_daily_cron)}
                onChange={(next) => setPolicy({ ...policy, enable_daily_cron: next ? 1 : 0 })}
                label="Bật Cron hằng ngày"
              />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Giờ chạy cố định hằng ngày (24h · HH:MM)
                </label>
                <input
                  type="time"
                  value={policy.daily_scan_time || '07:00'}
                  onChange={(e) => setPolicy({ ...policy, daily_scan_time: e.target.value })}
                  disabled={!policy.enable_daily_cron}
                  className="input-base font-mono disabled:opacity-50"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">Múi giờ (IANA Timezone)</label>
                <select
                  value={policy.scan_timezone || 'Asia/Ho_Chi_Minh'}
                  onChange={(e) => setPolicy({ ...policy, scan_timezone: e.target.value })}
                  disabled={!policy.enable_daily_cron}
                  className="input-base font-mono disabled:opacity-50"
                >
                  <option value="Asia/Ho_Chi_Minh">Asia/Ho_Chi_Minh (UTC+7 · Việt Nam)</option>
                  <option value="Asia/Singapore">Asia/Singapore (UTC+8)</option>
                  <option value="Asia/Tokyo">Asia/Tokyo (UTC+9)</option>
                  <option value="UTC">UTC (UTC+0)</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">Lần quét tự động gần nhất</label>
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                  <div className="font-mono font-semibold text-slate-800">
                    {policy.last_auto_scan_at || 'Chưa có lịch sử quét'}
                  </div>
                  {policy.last_auto_scan_summary && (
                    <div className="mt-0.5 truncate text-[11px] text-slate-500" title={policy.last_auto_scan_summary}>
                      {policy.last_auto_scan_summary}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleRunScanNow}
              disabled={scanningNow}
              className="btn-emerald"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              {scanningNow ? 'Đang quét tuổi nợ...' : 'Chạy quét tuổi nợ ngay'}
            </button>
            <button type="submit" disabled={saving || !canManage} className="btn-primary disabled:opacity-50">
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving ? 'Đang lưu...' : canManage ? 'Lưu Debt Policy lên ERPNext' : 'Khóa lưu (Cần Accounts Manager)'}
            </button>
          </div>
        </form>
      )}

      {/* Custom DocType: Reconciliation Rule */}
      <section className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <Sliders className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900">Reconciliation Rule (Quy tắc Đối soát Ngân hàng)</h2>
              <p className="text-xs text-slate-500">
                Điều khiển regex trích xuất mã hóa đơn, độ tin cậy tối thiểu, sai số làm tròn và cho phép tự động hạch toán
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!canManage}
            onClick={() => {
              setEditingRuleName(null)
              setRuleName('')
              setRuleDesc('')
              setShowNewRule(!showNewRule)
            }}
            className="btn-primary text-xs disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Thêm Quy tắc Đối soát
          </button>
        </div>

        {showNewRule && (
          <form onSubmit={handleSaveRule} className="border-b border-slate-100 bg-sky-50/40 p-5">
            {editingRuleName && (
              <div className="mb-3 text-xs font-bold text-sky-900">
                Đang chỉnh sửa Quy tắc Đối soát: <code className="font-mono">{editingRuleName}</code>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <input
                type="text"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                readOnly={Boolean(editingRuleName)}
                placeholder="Tên Rule (VD: TCB-Fast-Match)"
                className={`input-base ${editingRuleName ? 'bg-slate-100 text-slate-600' : ''}`}
                required
              />
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                className="input-base"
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
                className="input-base font-mono text-xs"
                required
              />
              <input
                type="number"
                value={minConf}
                onChange={(e) => setMinConf(e.target.value)}
                placeholder="Min confidence (%)"
                className="input-base font-mono"
              />
              <input
                type="number"
                value={tolerance}
                onChange={(e) => setTolerance(e.target.value)}
                placeholder="Sai số cho phép (VND)"
                className="input-base font-mono"
              />
              <ToggleSwitch
                checked={autoSubmit}
                onChange={setAutoSubmit}
                label="Cho phép Auto-Reconcile hàng loạt"
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={ruleDesc}
                onChange={(e) => setRuleDesc(e.target.value)}
                placeholder="Mô tả quy tắc..."
                className="input-base flex-1 py-1.5 text-xs"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowNewRule(false)
                    setEditingRuleName(null)
                  }}
                  className="btn-secondary text-xs"
                >
                  Hủy
                </button>
                <button type="submit" disabled={!canManage} className="btn-primary text-xs disabled:opacity-50">
                  {editingRuleName ? 'Cập nhật Rule lên ERPNext' : 'Lưu lên ERPNext'}
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/80">
              <tr>
                <th className="table-header-cell pl-6">Rule Name</th>
                <th className="table-header-cell">Chiều</th>
                <th className="table-header-cell">Regex Pattern</th>
                <th className="table-header-cell text-right">Min Conf</th>
                <th className="table-header-cell text-right">Sai số</th>
                <th className="table-header-cell">Auto-Submit</th>
                <th className="table-header-cell">Trạng thái</th>
                <th className="table-header-cell pr-6 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rules.map((r) => (
                <tr key={r.rule_name} className="transition-colors hover:bg-blue-50/30">
                  <td className="py-3.5 pl-6 pr-4">
                    <div className="font-semibold text-slate-900">{r.rule_name}</div>
                    <div className="text-xs text-slate-500">{r.description}</div>
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-700">
                      {r.direction}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    <code className="rounded-md bg-blue-50 px-2 py-1 font-mono text-xs font-medium text-blue-800">
                      {r.regex_pattern}
                    </code>
                  </td>
                  <td className="tabular-nums-strict px-4 py-3.5 text-right font-mono font-bold text-slate-900">
                    {r.min_confidence}%
                  </td>
                  <td className="tabular-nums-strict px-4 py-3.5 text-right font-mono text-xs text-slate-600">
                    {formatVND(r.tolerance_amount)}
                  </td>
                  <td className="px-4 py-3.5">
                    <button
                      type="button"
                      disabled={!canManage}
                      onClick={() => toggleRuleField(r, 'auto_submit')}
                      className={`cursor-pointer whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        r.auto_submit
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {r.auto_submit ? 'Auto-Batch: BẬT' : 'Duyệt tay'}
                    </button>
                  </td>
                  <td className="px-4 py-3.5">
                    <button
                      type="button"
                      disabled={!canManage}
                      onClick={() => toggleRuleField(r, 'enabled')}
                      className={`cursor-pointer whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        r.enabled
                          ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                          : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                      }`}
                    >
                      {r.enabled ? 'Đang bật' : 'Đã tắt'}
                    </button>
                  </td>
                  <td className="py-3.5 pl-4 pr-6 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!canManage}
                        onClick={() => handleStartEditRule(r)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                        title="Chỉnh sửa quy tắc đối soát"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={!canManage}
                        onClick={() => handleDeleteRule(r.rule_name)}
                        className="rounded-lg border border-rose-200 p-1.5 text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                        title="Xóa quy tắc đối soát khỏi ERPNext"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dynamic Policy & Contract RAG Store (ERPNext Custom DocType: Debt Policy Document) */}
      <section className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Kho Chính sách &amp; Hợp đồng RAG động (ERPNext DocType: Debt Policy Document · {policyDocs.length})
              </h2>
              <p className="text-xs text-slate-500">
                AI Agent tự động truy xuất các điều khoản đang bật tại đây (có thể gõ trực tiếp hoặc tải file <code>.txt</code> / <code>.md</code>) để trích dẫn chính xác vào thư nhắc nợ.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!canManage}
            onClick={() => {
              setEditingDocCode(null)
              setDocCode('')
              setDocTitle('')
              setDocCustomer('')
              setDocKeywords('')
              setDocExcerpt('')
              setDocFile(null)
              setShowNewDoc((v) => !v)
            }}
            className="btn-emerald text-xs disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Thêm / Tải lên Tài liệu RAG
          </button>
        </div>

        {showNewDoc && (
          <form onSubmit={handleSavePolicyDoc} className="space-y-3 border-b border-slate-100 bg-emerald-50/30 p-5">
            {editingDocCode && (
              <div className="text-xs font-bold text-emerald-900">
                Đang chỉnh sửa Tài liệu RAG: <code className="font-mono">{editingDocCode}</code>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <input
                type="text"
                value={docCode}
                onChange={(e) => setDocCode(e.target.value)}
                readOnly={Boolean(editingDocCode)}
                placeholder="Mã tài liệu (VD: HD-AP-2026-D4)"
                className={`input-base font-mono text-xs ${editingDocCode ? 'bg-slate-100 text-slate-600' : ''}`}
                required
              />
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Tiêu đề điều khoản / hợp đồng"
                className="input-base text-xs md:col-span-2"
                required
              />
              <select
                value={docCategory}
                onChange={(e) => setDocCategory(e.target.value as any)}
                className="input-base text-xs"
              >
                <option value="policy">Chính sách chung (policy)</option>
                <option value="contract">Hợp đồng riêng KH (contract)</option>
                <option value="guardrail">Quy chế kiểm soát (guardrail)</option>
              </select>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <input
                type="text"
                value={docTones}
                onChange={(e) => setDocTones(e.target.value)}
                placeholder="Cấp độ áp dụng: SOFT,FIRM,WARNING,ESCALATED"
                className="input-base font-mono text-xs"
              />
              <input
                type="text"
                value={docKeywords}
                onChange={(e) => setDocKeywords(e.target.value)}
                placeholder="Từ khóa cách nhau dấu phẩy (VD: phat cham tra, 30 ngay)"
                className="input-base text-xs"
              />
              <input
                type="text"
                value={docCustomer}
                onChange={(e) => setDocCustomer(e.target.value)}
                placeholder="Tên khách hàng trên ERPNext (tùy chọn)"
                className="input-base text-xs"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <textarea
                rows={3}
                value={docExcerpt}
                onChange={(e) => setDocExcerpt(e.target.value)}
                placeholder="Nhập nội dung điều khoản chính sách / hợp đồng (hoặc chọn file .txt/.md bên cạnh)..."
                className="input-base text-xs md:col-span-2"
                required={!docFile}
              />
              <div className="flex flex-col justify-between rounded-xl border border-dashed border-emerald-300 bg-white p-3 text-xs">
                <div>
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Hoặc tải file (.txt / .md)
                  </div>
                  <input
                    type="file"
                    accept=".txt,.md"
                    onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                    className="mt-2 block w-full text-[11px] text-slate-600"
                  />
                </div>
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewDoc(false)
                      setEditingDocCode(null)
                    }}
                    className="btn-secondary text-xs"
                  >
                    Hủy
                  </button>
                  <button type="submit" disabled={!canManage} className="btn-emerald text-xs disabled:opacity-50">
                    {editingDocCode ? 'Cập nhật lên ERPNext' : 'Lưu vào ERPNext'}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        <div className="divide-y divide-slate-100">
          {policyDocs.map((d) => (
            <div key={d.doc_code || d.doc_id} className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-blue-50 px-2 py-0.5 font-mono text-xs font-bold text-blue-800">
                    {d.doc_code || d.doc_id}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase text-slate-600">
                    {d.category}
                  </span>
                  {d.customer && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      KH: {d.customer}
                    </span>
                  )}
                  <span className="font-mono text-[11px] text-slate-400">
                    {(Array.isArray(d.tones) ? d.tones.join(' · ') : d.tones) || 'ALL'}
                  </span>
                </div>
                <div className="mt-1 text-sm font-bold text-slate-900">{d.title}</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{d.excerpt}</p>
                <div className="mt-1 text-[11px] text-slate-400">
                  Nguồn: {d.source} {d.source_filename ? `· File: ${d.source_filename}` : ''}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={!canManage}
                  onClick={() => handleToggleDocEnabled(d)}
                  className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${
                    d.enabled
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-100 text-slate-500'
                  }`}
                >
                  {d.enabled ? 'Đang bật' : 'Đã tắt'}
                </button>
                <button
                  type="button"
                  disabled={!canManage}
                  onClick={() => handleStartEditDoc(d)}
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  title="Chỉnh sửa nội dung tài liệu RAG"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={!canManage}
                  onClick={() => handleDeletePolicyDoc(d.doc_code || d.doc_id)}
                  className="rounded-lg border border-rose-200 p-1.5 text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                  title="Xóa tài liệu khỏi ERPNext"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
