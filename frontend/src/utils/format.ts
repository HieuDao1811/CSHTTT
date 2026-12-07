export function formatVND(value: number | undefined | null): string {
  const num = Number(value || 0)
  return new Intl.NumberFormat('vi-VN').format(Math.round(num)) + ' ₫'
}

export function formatShortVND(value: number): string {
  if (Math.abs(value) >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)} tỷ`
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} tr`
  return formatVND(value)
}

export function toneStyle(tone: string): {
  label: string
  shortLabel: string
  badge: string
  border: string
  dot: string
} {
  switch (tone) {
    case 'SOFT':
      return {
        label: 'Cấp 1 · Mềm dẻo',
        shortLabel: 'Mềm dẻo',
        badge: 'bg-sky-50 text-sky-800 border-sky-200/90',
        border: 'border-sky-300',
        dot: 'bg-sky-500',
      }
    case 'FIRM':
      return {
        label: 'Cấp 2 · Chuyên nghiệp',
        shortLabel: 'Chuyên nghiệp',
        badge: 'bg-blue-50 text-blue-800 border-blue-200/90',
        border: 'border-blue-300',
        dot: 'bg-blue-600',
      }
    case 'WARNING':
      return {
        label: 'Cấp 3 · Cảnh báo',
        shortLabel: 'Cảnh báo',
        badge: 'bg-amber-50 text-amber-900 border-amber-300/90',
        border: 'border-amber-400',
        dot: 'bg-amber-500',
      }
    case 'ESCALATED':
      return {
        label: 'Cấp 4 · Cảnh báo cuối',
        shortLabel: 'Pháp chế',
        badge: 'bg-rose-50 text-rose-800 border-rose-300/90',
        border: 'border-rose-400',
        dot: 'bg-rose-600',
      }
    default:
      return {
        label: tone,
        shortLabel: tone,
        badge: 'bg-slate-100 text-slate-700 border-slate-200',
        border: 'border-slate-300',
        dot: 'bg-slate-400',
      }
  }
}

export function tierBadge(tier: string): string {
  if (tier?.startsWith('A')) return 'bg-emerald-50 text-emerald-800 border-emerald-200/90'
  if (tier?.startsWith('B')) return 'bg-sky-50 text-sky-800 border-sky-200/90'
  if (tier?.startsWith('C')) return 'bg-amber-50 text-amber-900 border-amber-200/90'
  return 'bg-rose-50 text-rose-800 border-rose-200/90'
}
