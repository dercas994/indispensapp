// Indispensapp — notifiche push sui dispositivi (web push: Android, computer, iPhone con l'app sulla Home).
//   POST { action: 'key' }                      (utente) → chiave pubblica VAPID
//   POST { action: 'test' }                     (utente) → notifica di prova ai miei dispositivi
//   POST { action: 'send', user_ids, title, body, link, tag }   (x-cron-secret) → manda a quegli utenti
//   POST { action: 'scadenze' }                 (x-cron-secret, ogni ora) → avviso scadenze all'ora scelta
// Le chiavi VAPID le crea questa funzione alla prima richiesta e restano nel database (push_private).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { generateVapid, sendWebPush, type VapidKeys } from './webpush.ts'

const URL_ = Deno.env.get('SUPABASE_URL')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const APP = 'https://dercas994.github.io/indispensapp/'
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } })
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

let secretCache: string | null = null
async function cronSecret() {
  if (secretCache) return secretCache
  const { data } = await db.rpc('cron_secret')
  secretCache = (data as string) ?? ''
  return secretCache
}

async function priv(key: string) {
  const { data } = await db.from('push_private').select('value').eq('key', key).maybeSingle()
  return (data?.value as string | undefined) ?? null
}
let vapid: VapidKeys | null = null
async function keys(): Promise<VapidKeys> {
  if (vapid) return vapid
  let pub = await priv('vapid_public'), pri = await priv('vapid_private_jwk')
  if (!pub || !pri) {
    const k = await generateVapid()
    await db.from('push_private').upsert([{ key: 'vapid_public', value: k.publicKey }, { key: 'vapid_private_jwk', value: k.privateJwk }], { onConflict: 'key', ignoreDuplicates: true })
    pub = await priv('vapid_public'); pri = await priv('vapid_private_jwk')
  }
  vapid = { publicKey: pub!, privateJwk: pri! }
  return vapid
}

interface Msg { title: string; body: string; link?: string; tag?: string }

/** Manda a tutti i dispositivi degli utenti indicati; toglie quelli che non esistono più. */
async function sendTo(userIds: string[], m: Msg) {
  if (!userIds.length) return 0
  const { data: subs } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('kind', 'web').in('user_id', userIds)
  const k = await keys()
  const payload = JSON.stringify({ title: m.title, body: m.body, link: m.link ?? APP, tag: m.tag ?? 'indispensapp' })
  let ok = 0
  const gone: string[] = []
  await Promise.all((subs ?? []).map(async s => {
    try {
      const r = await sendWebPush({ endpoint: s.endpoint, p256dh: s.p256dh!, auth: s.auth! }, payload, k, 'mailto:indispensapp@users.noreply.github.com')
      if (r.ok) ok++
      else if (r.status === 404 || r.status === 410) gone.push(s.id)
      else console.log('push', r.status, (await r.text()).slice(0, 200))
    } catch (e) { console.log('push', (e as Error).message) }
  }))
  if (gone.length) await db.from('push_subscriptions').delete().in('id', gone)
  return ok
}

/* ---------------- avviso scadenze ---------------- */
function romeNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' })
    .formatToParts(new Date()).map(x => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 }
}
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]
const names = (list: { name: string }[]) => {
  const n = list.map(p => p.name)
  return n.length <= 2 ? n.join(' e ') : `${n.slice(0, 2).join(', ')} e altri ${n.length - 2}`
}

async function scadenze() {
  const { day, hour } = romeNow()
  const tomorrow = addDays(day, 1)
  const { data: people } = await db.from('profiles').select('id, last_expiry_notice').eq('notify_expiry', true).eq('notify_hour', hour)
  let sent = 0
  for (const u of people ?? []) {
    if (u.last_expiry_notice === day) continue
    const { data: hubs } = await db.from('hub_members').select('hub_id').eq('user_id', u.id)
    const ids = (hubs ?? []).map(h => h.hub_id)
    if (!ids.length) continue
    const { data: prods } = await db.from('products').select('name, expires_on').in('hub_id', ids).eq('status', 'attivo').lte('expires_on', tomorrow).order('expires_on')
    const expired = (prods ?? []).filter(p => p.expires_on < day)
    const today = (prods ?? []).filter(p => p.expires_on === day)
    const tom = (prods ?? []).filter(p => p.expires_on === tomorrow)
    let m: Msg | null = null
    if (today.length) m = { title: pick(['⏰ Oggi è il grande giorno', '⏰ Scade OGGI', '🍳 Cena creativa in vista']), body: `${names(today)} ${today.length === 1 ? 'scade' : 'scadono'} oggi.${tom.length ? ` Domani tocca a ${names(tom)}.` : ''}` }
    else if (tom.length) m = { title: pick(['👀 Domani scade qualcosa', '🫙 Il barattolo ti avvisa', '⏳ Tic tac']), body: `${names(tom)} ${tom.length === 1 ? 'scade' : 'scadono'} domani. Pensaci oggi!` }
    else if (expired.length) m = { title: pick(['🧪 Esperimenti in frigo', '😬 Qualcosa è scaduto']), body: `${names(expired)}: ${expired.length === 1 ? 'è scaduto' : 'sono scaduti'}. Annusa con prudenza e segnalo come buttato o mangiato.` }
    if (m) {
      m.link = APP + '#calendario'; m.tag = 'scadenze'
      sent += await sendTo([u.id], m)
    }
    await db.from('profiles').update({ last_expiry_notice: day }).eq('id', u.id)
  }
  return { ora: hour, inviati: sent }
}

/* ---------------- server ---------------- */
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  let body: Record<string, any> = {}
  try { body = await req.json() } catch { /* vuoto */ }

  const internal = !!req.headers.get('x-cron-secret') && req.headers.get('x-cron-secret') === await cronSecret()
  if (internal) {
    if (body.action === 'scadenze') return json(await scadenze())
    if (body.action === 'send') return json({ sent: await sendTo(body.user_ids ?? [], body as Msg) })
    return json({ error: 'azione sconosciuta' }, 400)
  }

  if (body.action === 'key') return json({ key: (await keys()).publicKey })
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: u } = await db.auth.getUser(token)
  if (!u?.user) return json({ error: 'Serve l’accesso' }, 401)
  if (body.action === 'test') {
    const n = await sendTo([u.user.id], { title: '🫙 Prova prova!', body: pick(['Funziona! Ora non hai più scuse per far scadere lo yogurt.', 'Se leggi questo, il barattolo sa dove trovarti 👀']), tag: 'prova' })
    return json({ sent: n })
  }
  return json({ error: 'azione sconosciuta' }, 400)
})
