import { connect, type ClientHttp2Session } from 'node:http2'
import { createPrivateKey, sign } from 'node:crypto'

/**
 * Notificações no app iOS do painel (Atlaz, br.com.helmer.atlaz, TestFlight),
 * pela Apple (APNs). O iPhone fica em PushSubscription com endpoint
 * "apns:<token>" (p256dh/auth vazios), junto dos navegadores.
 *
 * Chave: developer.apple.com > Keys > Apple Push Notifications service (a
 * "Doug Academy Push" vale pra todos os apps da equipe). Env APNS_KEY_ID e
 * APNS_KEY: o .p8 inteiro ou só o miolo em base64 numa linha (o Easypanel não
 * guarda quebra de linha).
 *
 * O ambiente não é guardado: tenta produção (TestFlight) e, se a Apple não
 * conhece o aparelho, o servidor de testes (app instalado pelo Xcode).
 */
const BUNDLE_ID = 'br.com.helmer.atlaz'
const TEAM_ID = process.env.APPLE_TEAM_ID ?? 'VNN8JL22C5'
export const PREFIXO_APNS = 'apns:'

export const tokenIosValido = (t: unknown): t is string => typeof t === 'string' && /^[0-9a-f]{32,200}$/i.test(t)

function chave() {
  const keyId = process.env.APNS_KEY_ID?.trim()
  const bruto = process.env.APNS_KEY?.trim()
  if (!keyId || !bruto) return null
  const miolo = bruto.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '')
  const pem = `-----BEGIN PRIVATE KEY-----\n${miolo.match(/.{1,64}/g)?.join('\n')}\n-----END PRIVATE KEY-----\n`
  return { keyId, pem }
}

/** Token da Apple (JWT ES256): vale 1 hora, refeito a cada 40 minutos. */
let guardado: { keyId: string; token: string; em: number } | undefined
function tokenApple(keyId: string, pem: string) {
  const agora = Date.now()
  if (guardado && guardado.keyId === keyId && agora - guardado.em < 40 * 60_000) return guardado.token
  const parte = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const corpo = `${parte({ alg: 'ES256', kid: keyId })}.${parte({ iss: TEAM_ID, iat: Math.floor(agora / 1000) })}`
  const assinatura = sign('sha256', Buffer.from(corpo), { key: createPrivateKey(pem), dsaEncoding: 'ieee-p1363' }).toString('base64url')
  guardado = { keyId, token: `${corpo}.${assinatura}`, em: agora }
  return guardado.token
}

const SERVIDORES = { producao: 'https://api.push.apple.com', testes: 'https://api.sandbox.push.apple.com' } as const
type Servidor = keyof typeof SERVIDORES

function postar(sessao: ClientHttp2Session, token: string, auth: string, payload: string) {
  return new Promise<{ status: number; motivo?: string }>(resolve => {
    const req = sessao.request({
      ':method': 'POST',
      ':path': `/3/device/${token}`,
      authorization: `bearer ${auth}`,
      'apns-topic': BUNDLE_ID,
      'apns-push-type': 'alert',
      'apns-priority': '10',
    })
    let status = 0
    let corpo = ''
    req.setTimeout(10_000, () => req.close())
    req.on('response', h => (status = Number(h[':status'])))
    req.on('data', c => (corpo += c))
    req.on('close', () => {
      let motivo: string | undefined
      try {
        motivo = corpo ? (JSON.parse(corpo) as { reason?: string }).reason : undefined
      } catch {}
      resolve({ status, motivo })
    })
    req.on('error', () => resolve({ status: 0 }))
    req.end(payload)
  })
}

/**
 * Manda pros iPhones (linhas de PushSubscription com endpoint "apns:...").
 * Devolve os ids das linhas de aparelhos que saíram (app apagado), pra apagar.
 */
export async function enviarApns(
  aparelhos: Array<{ id: string; endpoint: string }>,
  aviso: { title: string; body?: string; url?: string },
): Promise<string[]> {
  const c = chave()
  if (!c || !aparelhos.length) return []
  const auth = tokenApple(c.keyId, c.pem)
  const payload = JSON.stringify({
    aps: { alert: { title: aviso.title, body: aviso.body ?? '' }, sound: 'default' },
    url: aviso.url ?? '/admin',
  })
  const sessoes = new Map<Servidor, ClientHttp2Session>()
  const sessao = (s: Servidor) => {
    let aberta = sessoes.get(s)
    if (!aberta || aberta.closed || aberta.destroyed) {
      aberta = connect(SERVIDORES[s])
      aberta.on('error', () => {})
      sessoes.set(s, aberta)
    }
    return aberta
  }
  const sairam: string[] = []
  try {
    for (const a of aparelhos) {
      const token = a.endpoint.slice(PREFIXO_APNS.length)
      let r = await postar(sessao('producao'), token, auth, payload)
      if (r.status === 400 && r.motivo === 'BadDeviceToken') r = await postar(sessao('testes'), token, auth, payload)
      if (r.status === 410 || (r.status === 400 && r.motivo === 'BadDeviceToken')) sairam.push(a.id)
      else if (r.status !== 200) console.error('[apns]', r.status, r.motivo)
    }
  } catch (err) {
    console.error('[apns]', err)
  } finally {
    for (const s of sessoes.values()) s.close()
  }
  return sairam
}
