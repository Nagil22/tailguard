import Ionicons from '@expo/vector-icons/Ionicons'
import { Card } from 'heroui-native/card'
import { Image, Pressable, Text, View } from 'react-native'

import { formatChange, formatPrice, shortAddress, type Currency } from '../data-access/format'
import type { TokenReport } from '../data-access/types'
import { GuardUiAttribution } from './guard-ui-attribution'
import { GuardUiCheckRow } from './guard-ui-check-row'
import { VERDICT_STYLE } from './guard-ui-level'

const REASON: Record<string, string> = { not_found: 'not in CoinGecko', rate_limited: 'rate limited', error: 'failed to load' }

export function GuardUiRiskCard({
  report,
  currency,
  onToggleCurrency,
}: {
  report: TokenReport
  currency: Currency
  onToggleCurrency: () => void
}) {
  const v = VERDICT_STYLE[report.verdict]
  const price = currency === 'ngn' ? report.price.ngn : report.price.usd
  const change = report.price.change24hPct

  return (
    <View className="gap-4">
      {/* Token header */}
      <View className="flex-row items-center gap-3">
        {report.token.image ? (
          <Image className="h-12 w-12 rounded-full" source={{ uri: report.token.image }} />
        ) : (
          <View className="h-12 w-12 items-center justify-center rounded-full bg-neutral-200 dark:bg-neutral-800">
            <Ionicons color="#6B7280" name="help" size={24} />
          </View>
        )}
        <View className="flex-1">
          <Text className="text-xl font-semibold text-neutral-900 dark:text-white">
            {report.token.name ?? 'Unknown token'} {report.token.symbol ? `(${report.token.symbol})` : ''}
          </Text>
          <Text className="text-xs text-neutral-500">{shortAddress(report.token.address)}</Text>
        </View>
        <Pressable accessibilityLabel="Switch currency" className="items-end" onPress={onToggleCurrency}>
          <Text className="text-lg font-semibold text-neutral-900 dark:text-white">{formatPrice(price, currency)}</Text>
          <Text className={`text-xs ${change !== null && change < 0 ? 'text-red-600' : 'text-emerald-600'}`}>
            {formatChange(change)}
          </Text>
          <Text className="text-[10px] text-neutral-500">tap for {currency === 'usd' ? '₦' : '$'}</Text>
        </Pressable>
      </View>

      {/* Verdict */}
      <View className={`flex-row items-start gap-3 rounded-2xl p-4 ${v.bg}`}>
        <Ionicons color={v.color} name={v.icon} size={28} />
        <View className="flex-1 gap-1">
          <Text className="text-lg font-bold" style={{ color: v.color }}>
            {v.title}
          </Text>
          <Text className="text-sm leading-5 text-neutral-800 dark:text-neutral-200">{report.headline}</Text>
        </View>
      </View>

      {/* Checks */}
      <Card className="px-4 py-1">
        {report.checks.map((c) => (
          <GuardUiCheckRow check={c} key={c.id} />
        ))}
        <Text className="py-2 text-xs text-neutral-500">Tap a row to see what it means and verify the source.</Text>
      </Card>

      {report.unavailable.length ? (
        <Text className="text-xs text-neutral-500">
          Missing data: {report.unavailable.map((u) => `${u.source} (${REASON[u.reason] ?? u.reason})`).join(', ')}
        </Text>
      ) : null}

      <View className="gap-1">
        <GuardUiAttribution text={report.attribution.text} url={report.attribution.url} />
        <Text className="text-center text-[10px] text-neutral-400">
          Checked {new Date(report.fetchedAt).toLocaleTimeString()} · not financial advice
        </Text>
      </View>
    </View>
  )
}
