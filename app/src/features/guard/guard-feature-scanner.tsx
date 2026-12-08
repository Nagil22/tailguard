import Ionicons from '@expo/vector-icons/Ionicons'
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera'
import { router } from 'expo-router'
import { Button } from 'heroui-native/button'
import { useRef, useState } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'

import { extractAddress } from './data-access/api'

/**
 * Full-screen QR scanner. Accepts a bare token address, a Solana Pay URI
 * (solana:...?spl-token=<mint>) or any link that contains an address, then
 * hands the address to the Check screen.
 */
export function GuardFeatureScanner() {
  const [permission, requestPermission] = useCameraPermissions()
  const [hint, setHint] = useState<string | null>(null)
  const handled = useRef(false)

  function onScanned({ data }: BarcodeScanningResult) {
    if (handled.current) return
    const address = extractAddress(data)
    if (!address) {
      setHint('That QR code has no Solana token address in it. Try another.')
      return
    }
    handled.current = true
    router.navigate({ pathname: '/', params: { address } })
  }

  if (!permission) return <View className="flex-1 bg-black" />

  if (!permission.granted) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-black p-8">
        <Ionicons color="#fff" name="camera-outline" size={48} />
        <Text className="text-center text-base text-white">
          TailGuard needs the camera to read token QR codes. Nothing is recorded or uploaded.
        </Text>
        {permission.canAskAgain ? (
          <Button onPress={() => void requestPermission()}>
            <Button.Label>Allow camera</Button.Label>
          </Button>
        ) : (
          <Button onPress={() => void Linking.openSettings()}>
            <Button.Label>Open settings</Button.Label>
          </Button>
        )}
        <Text className="text-sm text-neutral-400 underline" onPress={() => router.back()}>
          Cancel
        </Text>
      </View>
    )
  }

  return (
    <View className="flex-1 bg-black">
      <CameraView
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        facing="back"
        onBarcodeScanned={onScanned}
        style={{ flex: 1 }}
      />
      {/* Overlay */}
      <View className="absolute inset-0 items-center justify-center" pointerEvents="box-none">
        <View className="h-64 w-64 rounded-3xl border-4 border-white/80" pointerEvents="none" />
        <Text className="mt-6 px-8 text-center text-base font-semibold text-white">
          {hint ?? 'Point at a token QR code'}
        </Text>
      </View>
      <Pressable
        accessibilityLabel="Close scanner"
        className="absolute right-5 top-14 h-11 w-11 items-center justify-center rounded-full bg-black/60"
        onPress={() => router.back()}
      >
        <Ionicons color="#fff" name="close" size={26} />
      </Pressable>
    </View>
  )
}
