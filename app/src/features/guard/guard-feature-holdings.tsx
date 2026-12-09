import Ionicons from '@expo/vector-icons/Ionicons'
import { router } from 'expo-router'
import { Card } from 'heroui-native/card'
import { useState } from 'react'
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native'

import { formatPrice, shortAddress, type Currency } from './data-access/format'
import type { HoldingRow, Verdict } from './data-access/types'
import { useHoldings } from './data-access/use-holdings'
import { GuardUiAttribution } from './ui/guard-ui-attribution'
import { VERDICT_STYLE } from './ui/guard-ui-level'

const BADGE: Record<Verdict, string> = { high: 'High risk', caution: 'Careful', lower: 'OK' }

function amountText(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return n < 1 ? n.toPrecision(3) : n.toFixed(2)
}

function HoldingItem({ row, currency, fx }: { row: HoldingRow; currency: Currency; fx: number | null }) {
  const badge = row.verdict ? VERDICT_STYLE[row.verdict] : null
  const value = row.valueUsd === null ? null : currency === 'ngn' && fx ? row.valueUsd * fx : row.valueUsd
  return (
    <Pressable
      accessibilityLabel={`${row.symbol ?? shortAddress(row.mint)}, ${row.verdict ? BADGE[row.verdict] : 'not checked'}. Open risk card.`}
      className="flex-row items-center gap-3 border-b border-neutral-200 py-3 dark:border-neutral-800"
      onPress={() => router.navigate({ pathname: '/', params: { address: row.mint } })}
    >
      {row.image ? (
        <Image className="h-9 w-9 rounded-full" source={{ uri: row.image }} />
      ) : (
        <View className="h-9 w-9 items-center justify-center rounded-full bg-neutral-200 dark:bg-neutral-800">
          <Ionicons color="#6B7280" name="help" size={18} />
        </View>
      )}
      <View className="flex-1">
        <Text className="text-base font-semibold text-neutral-900 dark:text-white">
          {row.symbol ?? shortAddress(row.mint)}
        </Text>
        <Text className="text-xs text-neutral-500">
          {amountText(row.amount)} · {value === null ? 'no price' : formatPrice(value, currency)}
        </Text>
      </View>
      {badge && row.verdict ? (
        <View className="flex-row items-center gap-1 rounded-full px-2 py-1" style={{ backgroundColor: `${badge.color}22` }}>
          <Ionicons color={badge.color} name={badge.icon} size={14} />
          <Text className="text-xs font-semibold" style={{ color: badge.color }}>
            {BADGE[row.verdict]}
          </Text>
        </View>
      ) : (
        <Text className="text-xs text-neutral-500">Tap to check</Text>
      )}
      <Ionicons color="#9CA3AF" name="chevron-forward" size={16} />
    </Pressable>
  )
}

/** Every token in the connected wallet, valued with CoinGecko and badged with TailGuard's risk verdict. */
export function GuardFeatureHoldings({ wallet }: { wallet: string }) {
  const q = useHoldings(wallet)
  const [currency, setCurrency] = useState<Currency>('usd')
  const fx = q.data?.usdToNgn ?? null
  const total = q.data ? (currency === 'ngn' && fx ? q.data.totalUsd * fx : q.data.totalUsd) : null
  const risky = q.data?.holdings.filter((h) => h.verdict === 'high').length ?? 0

  return (
    <Card className="gap-2 p-4">
      <View className="flex-row items-center gap-2">
        <Ionicons color="#059669" name="shield-half-outline" size={22} />
        <Card.Title className="flex-1 text-xl font-bold">Your tokens</Card.Title>
        <Pressable accessibilityLabel="Refresh holdings" disabled={q.isFetching} onPress={() => void q.refetch()}>
          <Ionicons color="#6B7280" name={q.isFetching ? 'sync-outline' : 'refresh-outline'} size={20} />
        </Pressable>
      </View>

      {q.isLoading ? (
        <View className="items-center gap-2 py-6">
          <ActivityIndicator />
          <Text className="text-sm text-neutral-500">Reading your wallet and checking each token…</Text>
        </View>
      ) : q.isError ? (
        <Text className="py-4 text-sm text-red-600">{(q.error as Error).message}</Text>
      ) : q.data ? (
        <>
          <Pressable onPress={() => setCurrency((c) => (c === 'usd' ? 'ngn' : 'usd'))}>
            <Text className="text-3xl font-bold text-neutral-900 dark:text-white">{formatPrice(total, currency)}</Text>
            <Text className="text-xs text-neutral-500">
              {q.data.sol.amount.toFixed(4)} SOL + {q.data.holdings.length} token{q.data.holdings.length === 1 ? '' : 's'} · tap
              for {currency === 'usd' ? '₦' : '$'}
            </Text>
          </Pressable>
          {risky > 0 ? (
            <View className="flex-row items-center gap-2 rounded-xl bg-red-50 p-3 dark:bg-red-950">
              <Ionicons color="#DC2626" name="alert-circle" size={18} />
              <Text className="flex-1 text-sm text-red-700 dark:text-red-300">
                {risky} token{risky > 1 ? 's' : ''} you hold {risky > 1 ? 'have' : 'has'} serious red flags. Tap to see why.
              </Text>
            </View>
          ) : null}
          {q.data.holdings.length === 0 ? (
            <Text className="py-4 text-sm text-neutral-500">No tokens in this wallet yet. Scan one before you buy.</Text>
          ) : (
            q.data.holdings.map((h) => <HoldingItem currency={currency} fx={fx} key={h.mint} row={h} />)
          )}
          {q.data.unchecked > 0 ? (
            <Text className="text-xs text-neutral-500">
              {q.data.unchecked} smaller holding{q.data.unchecked > 1 ? 's' : ''} not auto-checked: tap to check.
            </Text>
          ) : null}
          <View className="pt-2">
            <GuardUiAttribution text={q.data.attribution.text} url={q.data.attribution.url} />
          </View>
        </>
      ) : null}
    </Card>
  )
}
