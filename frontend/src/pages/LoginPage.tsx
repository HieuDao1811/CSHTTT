import { useState } from 'react'
import { KeyRound, Lock, ShieldCheck } from 'lucide-react'
import { api, setSessionToken } from '../api/client'
import type { AuthUser } from '../types'

interface LoginPageProps {
  onLoginSuccess: (user: AuthUser) => void
}

export default function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const res = await api.login(username.trim(), password)
      setSessionToken(res.token)
      const { token: _t, ...profile } = res
      onLoginSuccess(profile)
    } catch (err: any) {
      setError(err.message || 'Đăng nhập thất bại.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0B1220] px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white p-7 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-blue-800 font-extrabold text-white shadow-md">
            VT
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-slate-900">VietTech ERP + AI Control Tower</h1>
            <p className="text-xs text-slate-500">Xác thực trực tiếp bằng tài khoản User trên ERPNext v15</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Email / Tài khoản ERPNext
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="nv@viettech.vn hoặc ql@viettech.vn"
              className="input-base"
              autoFocus
              required
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">Mật khẩu</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Nhập mật khẩu tài khoản ERPNext"
              className="input-base"
              required
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <button type="submit" disabled={submitting} className="btn-primary w-full justify-center py-2.5">
            <Lock className="h-4 w-4" aria-hidden="true" />
            {submitting ? 'Đang xác thực với ERPNext...' : 'Đăng nhập bằng tài khoản ERPNext'}
          </button>
        </form>

        {/* Reference real ERPNext accounts created in site erp.local */}
        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-slate-800">
            <KeyRound className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            Tài khoản thật đã tạo trên ERPNext (Site erp.local)
          </div>
          <div className="mt-2.5 space-y-2 text-[11.5px]">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-2">
              <div>
                <div className="font-mono font-bold text-blue-700">nv@viettech.vn</div>
                <div className="text-slate-500">Cấp 1 · Accounts User (Lập nháp &amp; Trình duyệt)</div>
              </div>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                VietTech@2026
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50/40 px-2.5 py-2">
              <div>
                <div className="font-mono font-bold text-emerald-800">ql@viettech.vn</div>
                <div className="text-slate-600">Cấp 2 · Accounts Manager (Phê duyệt &amp; Gửi)</div>
              </div>
              <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700">
                VietTech@2026
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-2">
              <div>
                <div className="font-mono font-bold text-slate-800">Administrator</div>
                <div className="text-slate-500">System Manager (Toàn quyền hệ thống)</div>
              </div>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">admin</span>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>
              Mật khẩu xác thực trực tiếp qua Frappe Auth &amp; cấp phiên HMAC-SHA256 Signed Bearer Token.
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
