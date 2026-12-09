// Mirrors backend/src/report.ts. Keep in sync.
export type Level = 'ok' | 'warn' | 'danger' | 'unknown'
export type Verdict = 'high' | 'caution' | 'lower'

export interface Check {
  id: string
  label: string
  level: Level
  value: string
  detail: string
  source: { name: string; url?: string }
}

export interface TokenReport {
  established: boolean
  indexed: boolean
  verdict: Verdict
  headline: string
  counts: Record<Level, number>
  checks: Check[]
  token: { address: string; name: string | null; symbol: string | null; image: string | null }
  price: { usd: number | null; ngn: number | null; change24hPct: number | null; usdToNgn: number | null }
  topHolders: { rank: number; address: string; label: string | null; percentage: number | null }[]
  unavailable: { source: string; reason: 'not_found' | 'rate_limited' | 'error' }[]
  fetchedAt: string
  attribution: { text: string; url: string }
}

export interface HoldingRow {
  mint: string
  amount: number
  name: string | null
  symbol: string | null
  image: string | null
  priceUsd: number | null
  valueUsd: number | null
  verdict: Verdict | null
  headline: string | null
  counts: Record<Level, number> | null
}

export interface WalletHoldings {
  wallet: string
  sol: { amount: number; priceUsd: number | null; valueUsd: number | null }
  holdings: HoldingRow[]
  totalUsd: number
  unchecked: number
  usdToNgn: number | null
  fetchedAt: string
  attribution: { text: string; url: string }
}
