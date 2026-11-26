import { NextResponse } from 'next/server'
import { nanoid } from 'nanoid'
import { auth } from '@/auth'
import { db } from '@/lib/db'
import { PREFIXO_APNS, tokenIosValido } from '@/lib/apns'

/**
 * O app iOS (Atlaz), logado, dá o endereço do iPhone na Apple (POST { token })
 * e o tira ao sair (DELETE { token }). Fica em PushSubscription como
 * "apns:<token>", e recebe as mesmas notificações do navegador.
 */
async function ler(req: Request) {
  const session = await auth()
  const body = (await req.json().catch(() => ({}))) as { token?: unknown }
  return { userId: session?.user?.id, token: body.token }
}

export async function POST(req: Request) {
  const { userId, token } = await ler(req)
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!tokenIosValido(token)) return NextResponse.json({ error: 'Invalid token' }, { status: 400 })
  const endpoint = PREFIXO_APNS + token
  await db.$executeRaw`
    INSERT INTO "PushSubscription" (id, "userId", endpoint, p256dh, auth)
    VALUES (${nanoid()}, ${userId}, ${endpoint}, '', '')
    ON CONFLICT (endpoint) DO UPDATE SET "userId" = ${userId}
  `
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: Request) {
  const { userId, token } = await ler(req)
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!tokenIosValido(token)) return NextResponse.json({ error: 'Invalid token' }, { status: 400 })
  const endpoint = PREFIXO_APNS + token
  await db.$executeRaw`DELETE FROM "PushSubscription" WHERE endpoint = ${endpoint} AND "userId" = ${userId}`
  return NextResponse.json({ ok: true })
}
