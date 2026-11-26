import webPush from 'web-push'
import { db } from './db'
import { enviarApns, PREFIXO_APNS } from './apns'

export interface PushPayload {
  title: string
  body?: string
  url?: string
  icon?: string
}

let vapidReady = false
function initVapid() {
  if (vapidReady) return true
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  if (!pub || !priv) return false
  webPush.setVapidDetails(
    `mailto:${process.env.VAPID_EMAIL ?? 'contato@projetoatlaz.com'}`,
    pub,
    priv,
  )
  vapidReady = true
  return true
}

// O app iOS (endpoint "apns:<token>") recebe pela Apple (lib/apns.ts); os
// navegadores, por web push.
export async function sendPushToUser(userId: string, payload: PushPayload) {
  let subs: Array<{ id: string; endpoint: string; p256dh: string; auth: string }> = []
  try {
    subs = await db.$queryRaw`
      SELECT id, endpoint, p256dh, auth FROM "PushSubscription" WHERE "userId" = ${userId}
    `
  } catch {
    return // table not created yet
  }

  if (!subs.length) return

  const failed: string[] = []
  const iphones = subs.filter(s => s.endpoint.startsWith(PREFIXO_APNS))
  if (iphones.length) failed.push(...(await enviarApns(iphones, payload)))
  subs = subs.filter(s => !s.endpoint.startsWith(PREFIXO_APNS))

  if (!subs.length || !initVapid()) return apagar(failed)

  const notification = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url ?? '/admin',
    icon: payload.icon ?? '/icon-atlaz.png',
  })

  await Promise.allSettled(
    subs.map(async sub => {
      try {
        await webPush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          notification,
        )
      } catch (err: any) {
        // 410 Gone = subscription expired, remove it
        if (err?.statusCode === 410) failed.push(sub.id)
      }
    })
  )

  await apagar(failed)
}

/** Inscrições vencidas (410) e iPhones que apagaram o app saem da lista. */
async function apagar(failed: string[]) {
  if (failed.length) {
    await db.$executeRaw`
      DELETE FROM "PushSubscription" WHERE id = ANY(${failed}::text[])
    `
  }
}
