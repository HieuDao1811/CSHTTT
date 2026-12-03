export function formatVND(value: number | undefined | null): string {
  const num = Number(value || 0)
  return new Intl.NumberFormat('vi-VN').format(Math.round(num)) + ' ₫'
}

export function formatShortVND(value: number): string {
  if (Math.abs(value) >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)} tỷ`
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} tr`
  return formatVND(value)
}

export function toneStyle(tone: string): { label: string; badge: string; border: string } {
  switch (tone) {
    case 'SOFT':
      return {
        label: 'Cấp 1 · Mềm dẻo',
        badge: 'bg-sky-50 text-sky-700 border-sky-200',
        border: 'border-sky-300',
      }
    case 'FIRM':
      return {
        label: 'Cấp 2 · Chuyên nghiệp',
        badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        border: 'border-indigo-300',
      }
    case 'WARNING':
      return {
        label: 'Cấp 3 · Cảnh báo',
        badge: 'bg-amber-50 text-amber-800 border-amber-300',
        border: 'border-amber-400',
      }
    case 'ESCALATED':
      return {
        label: 'Cấp 4 · Cảnh báo cuối',
        badge: 'bg-rose-50 text-rose-700 border-rose-300',
        border: 'border-rose-400',
      }
    default:
      return {
        label: tone,
        badge: 'bg-slate-100 text-slate-700 border-slate-200',
        border: 'border-slate-300',
      }
  }
}

export function tierBadge(tier: string): string {
  if (tier?.startsWith('A')) return 'bg-emerald-50 text-emerald-700 border-emerald-200'
  if (tier?.startsWith('B')) return 'bg-sky-50 text-sky-700 border-sky-200'
  if (tier?.startsWith('C')) return 'bg-amber-50 text-amber-800 border-amber-200'
  return 'bg-rose-50 text-rose-700 border-rose-200'
}
