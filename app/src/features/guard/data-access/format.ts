export type Currency = 'usd' | 'ngn'

export function formatPrice(value: number | null, currency: Currency): string {
  if (value === null) return '—'
  const sym = currency === 'ngn' ? '₦' : '$'
  if (value === 0) return `${sym}0.00`
  if (value >= 1000) return `${sym}${value.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
  if (value >= 1) return `${sym}${value.toFixed(2)}`
  return `${sym}${value.toPrecision(4)}`
}

export function formatChange(pct: number | null): string {
  if (pct === null) return ''
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% 24h`
}

export function shortAddress(a: string): string {
  return `${a.slice(0, 4)}…${a.slice(-4)}`
}
