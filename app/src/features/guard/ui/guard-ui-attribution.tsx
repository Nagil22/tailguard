import * as Linking from 'expo-linking'
import { Text } from 'react-native'

/** CoinGecko attribution, required wherever CoinGecko data is shown. */
export function GuardUiAttribution({ text = 'Data provided by CoinGecko', url = 'https://www.coingecko.com' }) {
  const [before] = text.split('CoinGecko')
  return (
    <Text className="text-center text-xs text-neutral-500 dark:text-neutral-400">
      {before}
      <Text className="text-emerald-700 underline dark:text-emerald-400" onPress={() => void Linking.openURL(url)}>
        CoinGecko
      </Text>
    </Text>
  )
}
