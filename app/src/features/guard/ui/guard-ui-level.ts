import type Ionicons from '@expo/vector-icons/Ionicons'
import type { ComponentProps } from 'react'
import type { Level, Verdict } from '../data-access/types'

type IconName = ComponentProps<typeof Ionicons>['name']

export const LEVEL_STYLE: Record<Level, { icon: IconName; color: string; label: string }> = {
  danger: { icon: 'alert-circle', color: '#DC2626', label: 'Red flag' },
  warn: { icon: 'warning', color: '#D97706', label: 'Caution' },
  unknown: { icon: 'help-circle', color: '#6B7280', label: 'Unknown' },
  ok: { icon: 'checkmark-circle', color: '#059669', label: 'OK' },
}

export const VERDICT_STYLE: Record<Verdict, { title: string; color: string; bg: string; icon: IconName }> = {
  high: { title: 'High risk', color: '#DC2626', bg: 'bg-red-50 dark:bg-red-950', icon: 'skull-outline' },
  caution: { title: 'Be careful', color: '#D97706', bg: 'bg-amber-50 dark:bg-amber-950', icon: 'warning-outline' },
  lower: { title: 'No major red flags', color: '#059669', bg: 'bg-emerald-50 dark:bg-emerald-950', icon: 'shield-checkmark-outline' },
}
