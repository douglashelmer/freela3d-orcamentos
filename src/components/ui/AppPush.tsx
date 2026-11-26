'use client'

import { useEffect } from 'react'

/**
 * Só no app iOS (Atlaz, Capacitor com o plugin PushNotifications nativo): pede
 * a permissão de notificação uma vez, dá o endereço do iPhone ao servidor
 * (/api/push/ios) e, num toque na notificação, abre a página dela.
 * No navegador não faz nada (lá vale o PushNotificationToggle).
 */
type Ouvinte = { remove: () => unknown }
type Permissao = { receive: string }
type Push = {
  checkPermissions(): Promise<Permissao>
  requestPermissions(): Promise<Permissao>
  register(): Promise<void>
  addListener(evento: 'registration', cb: (t: { value: string }) => void): Promise<Ouvinte> | Ouvinte
  addListener(
    evento: 'pushNotificationActionPerformed',
    cb: (a: { notification?: { data?: { url?: unknown } } }) => void,
  ): Promise<Ouvinte> | Ouvinte
}

function plugin(): Push | null {
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; Plugins?: Record<string, unknown> }
  }).Capacitor
  if (!cap?.isNativePlatform?.()) return null
  return (cap.Plugins?.PushNotifications as Push | undefined) ?? null
}

export function AppPush() {
  useEffect(() => {
    const push = plugin()
    if (!push) return
    let vivo = true
    const ouvintes = [
      Promise.resolve(
        push.addListener('pushNotificationActionPerformed', ({ notification }) => {
          const url = notification?.data?.url
          if (typeof url === 'string' && url.startsWith('/')) window.location.assign(url)
        }),
      ),
      Promise.resolve(
        push.addListener('registration', ({ value }) => {
          fetch('/api/push/ios', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: value }),
          }).catch(() => {})
        }),
      ),
    ]
    ;(async () => {
      let { receive } = await push.checkPermissions()
      if (receive === 'prompt' || receive === 'prompt-with-rationale') ({ receive } = await push.requestPermissions())
      if (vivo && receive === 'granted') await push.register()
    })().catch(() => {})
    return () => {
      vivo = false
      for (const o of ouvintes) o.then(x => x.remove()).catch(() => {})
    }
  }, [])
  return null
}
