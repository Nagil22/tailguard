import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'

import type { Check } from '../data-access/types'
import { LEVEL_STYLE } from './guard-ui-level'

export function GuardUiCheckRow({ check }: { check: Check }) {
  const [open, setOpen] = useState(check.level === 'danger')
  const style = LEVEL_STYLE[check.level]

  return (
    <Pressable
      accessibilityLabel={`${check.label}: ${check.value}, ${style.label}`}
      className="gap-2 border-b border-neutral-200 py-3 dark:border-neutral-800"
      onPress={() => setOpen((v) => !v)}
    >
      <View className="flex-row items-center gap-3">
        <Ionicons color={style.color} name={style.icon} size={22} />
        <Text className="flex-1 text-base text-neutral-900 dark:text-white">{check.label}</Text>
        <Text className="text-base font-semibold" style={{ color: style.color }}>
          {check.value}
        </Text>
      </View>
      {open ? (
        <View className="gap-1 pl-9">
          <Text className="text-sm leading-5 text-neutral-700 dark:text-neutral-300">{check.detail}</Text>
          {check.source.url ? (
            <Text
              className="text-xs text-sky-700 underline dark:text-sky-400"
              onPress={() => void Linking.openURL(check.source.url!)}
            >
              Source: {check.source.name} · verify
            </Text>
          ) : (
            <Text className="text-xs text-neutral-500">Source: {check.source.name}</Text>
          )}
        </View>
      ) : null}
    </Pressable>
  )
}
