import React, { useEffect, useState } from 'react'
import { AppState, Platform, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import * as SplashScreen from 'expo-splash-screen'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useFonts } from 'expo-font'
import { Rajdhani_500Medium, Rajdhani_600SemiBold, Rajdhani_700Bold } from '@expo-google-fonts/rajdhani'
import { ShareTechMono_400Regular } from '@expo-google-fonts/share-tech-mono'
import { canDrawOverlays, overlaySupported, startOverlay, stopOverlay } from './modules/capri-apps'
import { link } from './src/link/client'
import { SettingsProvider, useSettings } from './src/store/settings'
import { Boot } from './src/screens/Boot'
import { Home } from './src/screens/Home'
import { SettingsScreen } from './src/screens/SettingsScreen'
import { Setup } from './src/screens/Setup'
import { cp } from './src/theme'

void SplashScreen.preventAutoHideAsync().catch(() => undefined)

type Page = 'boot' | 'setup' | 'home' | 'settings'

function Root(): React.JSX.Element {
  const { settings, loaded } = useSettings()
  const [linkReady, setLinkReady] = useState(false)
  const [page, setPage] = useState<Page>('boot')
  const [booted, setBooted] = useState(false)

  useEffect(() => {
    link
      .init()
      .catch(() => undefined)
      .finally(() => setLinkReady(true))
  }, [])

  const ready = loaded && linkReady
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined)
  }, [ready])

  // Keep the link to the PC up only while the app is in front
  useEffect(() => {
    if (!linkReady) return
    if (AppState.currentState === 'active') link.start()
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') link.start()
      else if (s === 'background') link.stop()
    })
    return () => sub.remove()
  }, [linkReady])

  // Floating Capri (Android): hidden while the app is open, over everything once it's left
  useEffect(() => {
    if (!overlaySupported || !ready) return
    const sync = (state: string): void => {
      if (!settings.overlay || !settings.setupDone || !canDrawOverlays()) {
        stopOverlay()
        return
      }
      startOverlay(settings.lang, settings.name, settings.voice, state !== 'active')
    }
    sync(AppState.currentState ?? 'active')
    const sub = AppState.addEventListener('change', sync)
    return () => sub.remove()
  }, [ready, settings.overlay, settings.setupDone, settings.lang, settings.name, settings.voice])

  useEffect(() => {
    if (booted && ready && page === 'boot') setPage(settings.setupDone ? 'home' : 'setup')
  }, [booted, ready, page, settings.setupDone])

  if (!ready) return <View style={{ flex: 1, backgroundColor: cp.bg }} />
  if (page === 'boot') return <Boot onDone={() => setBooted(true)} />
  if (page === 'setup')
    return (
      <Setup
        onDone={() => {
          link.start()
          setPage('home')
        }}
      />
    )
  if (page === 'settings') return <SettingsScreen onClose={() => setPage('home')} onReset={() => setPage('setup')} />
  return <Home onSettings={() => setPage('settings')} />
}

export default function App(): React.JSX.Element | null {
  const [fontsLoaded] = useFonts({ Rajdhani_500Medium, Rajdhani_600SemiBold, Rajdhani_700Bold, ShareTechMono_400Regular })
  if (!fontsLoaded) return null
  const app = (
    <SafeAreaProvider style={{ backgroundColor: cp.bg }}>
      <StatusBar style="light" />
      <SettingsProvider>
        <Root />
      </SettingsProvider>
    </SafeAreaProvider>
  )
  if (Platform.OS !== 'web') return app
  // Browser preview: the app in a phone-sized frame
  return (
    <View style={{ flex: 1, backgroundColor: '#050304', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 400, height: '100%', maxHeight: 860, borderWidth: 1, borderColor: cp.redLine, overflow: 'hidden' }}>{app}</View>
    </View>
  )
}
