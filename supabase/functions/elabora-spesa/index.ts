// Indispensapp — elaborazione della spesa nel cloud.
//
// L'app carica le foto nel bucket privato "scansioni", poi chiama questa funzione.
// Qui le foto vengono lette con Gemini (chiave personale di chi ha fatto la spesa,
// cifrata nel Vault), trasformate in voci da rivedere e subito CANCELLATE.
//
//   POST { action: 'invia',   session_id }   (utente) → mette in coda e avvia
//   POST { action: 'annulla', session_id }   (utente) → annulla e cancella foto e miniature
//   POST { action: 'process', session_id }   (x-cron-secret) → elabora il prossimo gruppo di foto
//   POST { action: 'cron' }                  (x-cron-secret, ogni 10 minuti) → riprende sessioni
//                                             in pausa o bloccate e fa pulizia
//
// Cascata dei modelli: tabella ai_models (prima i "leggeri" per rank). Se un modello
// finisce la quota (429) si passa al successivo; se finiscono tutti la sessione va
// "in_pausa" e riparte da sola dopo il reset giornaliero (mezzanotte del Pacifico).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void }

const URL_ = Deno.env.get('SUPABASE_URL')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const SELF = `${URL_}/functions/v1/elabora-spesa`
const BATCH = 12 // foto per chiamata: abbastanza per abbinare fronte e data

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

/* ------------------------------------------------------------------ */
/*  Categorie (stesse dell'app) e durate indicative per le stime       */
/* ------------------------------------------------------------------ */
const CATEGORY_DAYS: Record<string, number> = {
  latticini: 7, formaggi: 21, uova: 28, carne: 3, pesce: 2, salumi: 10, frutta: 7, verdura: 6, pronti: 4,
  surgelati: 180, pane: 4, pasta: 365, scatolame: 730, dolci: 120, condimenti: 240, bevande: 180, altro: 30,
}
const CATEGORIES = Object.keys(CATEGORY_DAYS)

function todayRome() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date()) // YYYY-MM-DD
}
function addDays(iso: string, n: number) {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
}
function validDate(s: unknown): string | null {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null
  const d = new Date(s + 'T12:00:00Z')
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null
  const y = d.getUTCFullYear()
  return y >= 2015 && y <= 2045 ? s : null
}
/** Momento in cui le quote giornaliere di Gemini ripartono (mezzanotte del Pacifico) + 5 minuti. */
function nextQuotaReset() {
  const now = new Date()
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(now).map(x => [x.type, x.value]))
  const elapsed = (Number(p.hour) % 24) * 3600 + Number(p.minute) * 60 + Number(p.second)
  return new Date(now.getTime() + (86400 - elapsed + 300) * 1000)
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const memKey = (name: string, brand: string) => (name.trim() + '|' + brand.trim()).replace(/\s+/g, ' ').toLowerCase()
// stessa chiave della funzione SQL price_key: nome | marca | formato (senza spazi)
const priceKey = (name: string, brand: string, size: string) =>
  [name.trim().replace(/\s+/g, ' ').toLowerCase(), brand.trim().replace(/\s+/g, ' ').toLowerCase(), size.replace(/\s+/g, '').replace(/,/g, '.').toLowerCase()].join('|')

/** Prezzo del prodotto preciso: prima quello pagato in questa casa, poi la media della comunità. */
async function fillPrices(hubId: string, rows: Record<string, any>[]) {
  if (!rows.length) return
  const keys = [...new Set(rows.map(r => priceKey(r.name, r.brand, r.size)))]
  const [{ data: own }, { data: shared }] = await Promise.all([
    db.from('products').select('name, brand, size, price').eq('hub_id', hubId).not('price', 'is', null).in('price_source', ['scontrino', 'manuale']).order('created_at', { ascending: false }).limit(500),
    db.from('price_catalog').select('key, median').in('key', keys),
  ])
  const mine = new Map<string, number>()
  for (const p of own ?? []) { const k = priceKey(p.name, p.brand, p.size); if (!mine.has(k)) mine.set(k, Number(p.price)) }
  const all = new Map((shared ?? []).map(c => [c.key as string, Number(c.median)]))
  for (const r of rows) {
    const k = priceKey(r.name, r.brand, r.size)
    if (mine.has(k)) { r.price = mine.get(k); r.price_source = 'casa' }
    else if (all.has(k)) { r.price = all.get(k); r.price_source = 'comunita' }
  }
}

/* ------------------------------------------------------------------ */
/*  Gemini                                                             */
/* ------------------------------------------------------------------ */
interface AiItem {
  name: string; brand?: string; size?: string; category: string; quantity: number; location: string
  expires_on?: string | null; expiry_source: string; confidence: string; note?: string; photos: number[]; front_photo?: number; item_no?: number
}

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          brand: { type: 'STRING' },
          size: { type: 'STRING' },
          category: { type: 'STRING', enum: CATEGORIES },
          quantity: { type: 'NUMBER' },
          location: { type: 'STRING', enum: ['frigo', 'dispensa', 'freezer'] },
          expires_on: { type: 'STRING', nullable: true },
          expiry_source: { type: 'STRING', enum: ['letta', 'stimata'] },
          confidence: { type: 'STRING', enum: ['alta', 'media', 'bassa'] },
          note: { type: 'STRING' },
          photos: { type: 'ARRAY', items: { type: 'INTEGER' } },
          front_photo: { type: 'INTEGER' },
          item_no: { type: 'INTEGER' },
        },
        required: ['name', 'category', 'quantity', 'location', 'expiry_source', 'confidence', 'photos'],
      },
    },
  },
  required: ['items'],
}

interface Photo { id: string; path: string; thumb_path: string | null; item_no: number | null; role: string | null }

function prompt(n: number, kind: string, today: string, known: string[] = [], guided = false) {
  const mode = guided
    ? `Le foto sono già raggruppate per CONFEZIONE: accanto a ogni foto trovi "confezione N" e se è il fronte, la data o una foto in più.
Ogni confezione N è un oggetto fisico DISTINTO che è stato comprato: restituisci ESATTAMENTE una voce per ogni confezione N (con item_no = N), anche se due confezioni sono identiche. Non unirle tra loro e non dividerle.
quantity = 1 per ogni confezione, a meno che nella foto del fronte si vedano chiaramente più pezzi uguali separati (allora conta i pezzi).
La data di una confezione si legge nelle sue foto "data" (retro, tappo, fondo, bordo). Se una confezione non ha foto "data", cercala nella foto del fronte:
molti prodotti (carne e pesce in vaschetta, affettati, formaggi al banco) hanno l'etichetta con la data proprio davanti. Se non c'è da nessuna parte, stimala.`
    : kind === 'cumulativa'
    ? `La foto mostra PIÙ prodotti insieme (la spesa appoggiata sul tavolo). Elenca ogni prodotto riconoscibile; quantity = numero di confezioni uguali visibili. Le date di solito non si leggono: in quel caso stimale.`
    : `Ogni prodotto è fotografato di solito con 1 o 2 foto CONSECUTIVE: il fronte e il punto con la data di scadenza (a volte la data è nella stessa foto del fronte). Abbina le foto dello stesso prodotto in un'unica voce. Se più confezioni uguali compaiono nella stessa foto, usa quantity per contarle. Se due voci sono lo stesso prodotto con la stessa scadenza, uniscile sommando quantity.`
  return `Sei il lettore di etichette di "Indispensapp", un'app italiana per gestire dispensa, frigo e scadenze.
Oggi è ${today}. Ti invio ${n} foto numerate da 0 a ${n - 1}, nell'ordine in cui sono state scattate.
${mode}

Per ogni prodotto restituisci:
- name: nome breve e chiaro in italiano, senza marca (es. "Yogurt greco bianco", "Passata di pomodoro").
- brand: la marca, se visibile. size: formato (es. "500 g", "1 L", "6 x 125 g").
- category: uno di ${CATEGORIES.join(', ')}.
- location: dove va conservato appena comprato, chiuso: frigo, dispensa o freezer (i surgelati in freezer).
- expires_on: data di scadenza in formato YYYY-MM-DD.
  Sulle confezioni italiane trovi "da consumarsi entro", "da consumarsi preferibilmente entro", "TMC", "scad.".
  Formati: gg/mm/aa, gg.mm.aaaa, gg mm aa, mm/aaaa (in quel caso usa l'ultimo giorno del mese). Anno a 2 cifre = 20xx.
  I codici di lotto (es. "L2341", "LOT") NON sono date. Se la data letta è già passata, riportala comunque.
- expiry_source: "letta" se l'hai letta sulla confezione; "stimata" se non è visibile: in quel caso metti in expires_on una stima prudente della durata tipica di quel prodotto a partire da oggi.
- confidence: "alta" se nome e data sono chiari, "media" se qualcosa è incerto, "bassa" se stai indovinando.
- note: nota brevissima in italiano solo se utile (es. "data parzialmente coperta", "foto sfocata").
- photos: gli indici delle foto usate per questo prodotto. front_photo: l'indice della foto che lo mostra meglio.
Ignora le foto senza prodotti (vuote, sfocate, mani, scontrini) e non inventare prodotti che non vedi.${known.length ? `

Prodotti già comprati in questa casa (se ne riconosci uno, usa ESATTAMENTE lo stesso nome e la stessa marca):
${known.join('\n')}` : ''}`
}

const RECEIPT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    prices: { type: 'ARRAY', items: { type: 'OBJECT', properties: { index: { type: 'INTEGER' }, unit_price: { type: 'NUMBER' } }, required: ['index', 'unit_price'] } },
  },
  required: ['prices'],
}

function receiptPrompt(list: string[]) {
  return `Ti invio uno o più scontrini di un supermercato italiano e l'elenco dei prodotti comprati (letti dalle foto delle confezioni).
Per ogni prodotto dell'elenco trova la riga dello scontrino che gli corrisponde (i nomi sugli scontrini sono abbreviati) e restituisci il prezzo in euro di UNA confezione:
se la riga riguarda più pezzi (es. "2 x 1,29" oppure quantità 2), dividi. Considera gli sconti scritti sotto la riga. Se un prodotto non è sullo scontrino, non includerlo.
Elenco (indice: prodotto):
${list.join('\n')}`
}

type GeminiResult =
  | { kind: 'ok'; data: Record<string, any>; model: string }
  | { kind: 'paused'; resumeAt: Date; message: string }
  | { kind: 'badkey'; message: string }

async function callGemini(key: string, model: string, images: string[], text: string, schema: unknown, labels?: string[], thinking = true) {
  const parts: unknown[] = [{ text }]
  images.forEach((b64, i) => { parts.push({ text: labels?.[i] ?? `Foto ${i}:` }); parts.push({ inline_data: { mime_type: 'image/jpeg', data: b64 } }) })
  const generationConfig: Record<string, unknown> = { temperature: 0.1, responseMimeType: 'application/json', responseSchema: schema, maxOutputTokens: 8192 }
  // I modelli Gemini 3 ragionano a lungo di default: per leggere etichette basta poco (molto più veloce).
  if (thinking) generationConfig.thinkingConfig = { thinkingLevel: 'low' }
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig }),
    signal: AbortSignal.timeout(35_000),
  })
  const j = await r.json().catch(() => ({}))
  return { status: r.status, body: j as Record<string, any> }
}

async function askGemini(key: string, userId: string, images: string[], text: string, schema: unknown, tier: 'leggero' | 'pro', labels?: string[]): Promise<GeminiResult> {
  const nowIso = new Date().toISOString()
  const [{ data: models }, { data: ex }] = await Promise.all([
    db.from('ai_models').select('model').eq('enabled', true).eq('tier', tier).order('rank'),
    db.from('ai_quota_exhausted').select('model, until').eq('user_id', userId).gt('until', nowIso),
  ])
  const blocked = new Map((ex ?? []).map(e => [e.model as string, new Date(e.until as string)]))
  const exhaust = async (model: string, until: Date) => {
    blocked.set(model, until)
    await db.from('ai_quota_exhausted').upsert({ user_id: userId, model, until: until.toISOString() })
  }

  let overloaded = false
  for (const { model } of (models ?? []) as { model: string }[]) {
    if (blocked.has(model)) continue
    let thinking = true
    for (let attempt = 0; attempt < 3; attempt++) {
      let res: { status: number; body: Record<string, any> }
      const t0 = Date.now()
      try { res = await callGemini(key, model, images, text, schema, labels, thinking) } catch (e) {
        // troppo lento o rete giù: non riprovo lo stesso modello (si sforerebbe il tempo massimo), passo al prossimo
        console.log(model, 'errore di rete', (e as Error).message, `${Date.now() - t0}ms`); overloaded = true; break
      }
      console.log(model, res.status, `${Date.now() - t0}ms`, images.length, 'foto')
      const err = res.body?.error
      if (res.status === 200) {
        const cand = res.body?.candidates?.[0]
        const out = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('')
        try {
          return { kind: 'ok', data: JSON.parse(out) as Record<string, any>, model }
        } catch {
          console.log(model, 'risposta non leggibile', cand?.finishReason, out.slice(0, 200))
          break // prova il modello successivo
        }
      }
      const msg = String(err?.message ?? '')
      const details = JSON.stringify(err?.details ?? [])
      console.log(model, res.status, err?.status, msg.slice(0, 200))
      if (res.status === 400 && thinking && /thinking/i.test(msg)) { thinking = false; continue } // modello senza thinkingLevel
      if (res.status === 429) {
        const perDay = /PerDay|per day|daily/i.test(details + msg)
        const delay = Number((details.match(/"retryDelay":"(\d+)/) ?? [])[1] ?? 0)
        if (!perDay && attempt === 0 && delay > 0 && delay <= 20) { await sleep(delay * 1000 + 500); continue }
        await exhaust(model, perDay ? nextQuotaReset() : new Date(Date.now() + Math.max(delay, 120) * 1000))
        break
      }
      if (res.status === 404 || (res.status === 400 && /not found|not supported|is not available/i.test(msg))) {
        await exhaust(model, new Date(Date.now() + 7 * 86400_000)); break // modello ritirato o non disponibile
      }
      if ((res.status === 400 || res.status === 401 || res.status === 403) && /api key|API_KEY|permission|unauthori/i.test(msg + err?.status)) {
        return { kind: 'badkey', message: 'La chiave Gemini non funziona: controllala o sostituiscila in Altro.' }
      }
      // 5xx = modello sovraccarico: inutile insistere, si passa subito al prossimo
      if (res.status >= 500) overloaded = true
      break
    }
  }
  if (overloaded) return { kind: 'paused', resumeAt: new Date(Date.now() + 3 * 60_000), message: 'Gemini è intasato in questo momento 🥵 Riprovo da solo tra pochi minuti.' }
  const next = [...blocked.values()].sort((a, b) => a.getTime() - b.getTime())[0]
  const resumeAt = next && next.getTime() > Date.now() ? next : new Date(Date.now() + 30 * 60_000)
  return { kind: 'paused', resumeAt, message: 'Gemini ha mangiato troppo per oggi 😵 Riprendo da solo appena si libera.' }
}

/* ------------------------------------------------------------------ */
/*  Elaborazione di una sessione (un gruppo di foto per chiamata)      */
/* ------------------------------------------------------------------ */
async function kick(sessionId: string) {
  try {
    await fetch(SELF, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cron-secret': await cronSecret() },
      body: JSON.stringify({ action: 'process', session_id: sessionId }), signal: AbortSignal.timeout(4000),
    })
  } catch { /* il giro pianificato la riprende comunque */ }
}

/** Notifica a chi ha fatto la spesa (funzione "push"). */
async function notify(userId: string, title: string, body: string) {
  try {
    await fetch(`${URL_}/functions/v1/push`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cron-secret': await cronSecret() },
      body: JSON.stringify({ action: 'send', user_ids: [userId], title, body, link: 'https://dercas994.github.io/indispensapp/#spesa', tag: 'spesa' }),
      signal: AbortSignal.timeout(8000),
    })
  } catch (e) { console.log('notifica', (e as Error).message) }
}

const setSession = (id: string, patch: Record<string, unknown>) =>
  db.from('shopping_sessions').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)

async function processSession(sessionId: string) {
  const started = Date.now()
  const { data: claimed } = await db.rpc('claim_session', { p_session: sessionId })
  const s = (claimed as Record<string, any>[] | null)?.[0]
  if (!s) return
  try {
    const { data: pending } = await db.from('session_photos').select('id, path, thumb_path, item_no, role')
      .eq('session_id', sessionId).eq('processed', false).eq('is_receipt', false).order('created_at').limit(40)
    if (!pending?.length) return await finish(sessionId)
    // un gruppo di ~12 foto, senza spezzare le foto della stessa confezione
    const photos: Photo[] = []
    for (const p of pending as Photo[]) {
      const last = photos[photos.length - 1]
      if (photos.length >= BATCH && (p.item_no == null || !last || p.item_no !== last.item_no)) break
      photos.push(p)
    }

    const { data: memory } = await db.from('product_memory').select('*').eq('hub_id', s.hub_id).order('times', { ascending: false }).limit(150)
    const mem = (memory ?? []) as Record<string, any>[]
    const known = mem.map(m => `- ${m.name}${m.brand ? ` (${m.brand})` : ''}`)

    const { data: key } = await db.rpc('read_gemini_key', { p_user: s.created_by })
    if (!key) {
      await setSession(sessionId, { status: 'errore', error: 'Manca la chiave Gemini: collegala in Altro e poi riprova.' })
      return void await notify(s.created_by, '🔑 Manca la chiave Gemini', 'Collegala in Altro e premi Riprova sulla spesa.')
    }

    const images: string[] = []
    const used: Photo[] = []
    for (const p of photos) {
      const { data, error } = await db.storage.from('scansioni').download(p.path)
      if (error || !data) { console.log('foto mancante', p.path, error?.message); continue }
      images.push(encodeBase64(new Uint8Array(await data.arrayBuffer())))
      used.push(p)
    }
    const missing = photos.filter(p => !used.includes(p))
    if (missing.length) await db.from('session_photos').update({ processed: true }).in('id', missing.map(p => p.id))

    if (images.length) {
      const guided = s.kind !== 'cumulativa' && used.every(p => p.item_no != null)
      const roleName: Record<string, string> = { fronte: 'fronte', data: 'data di scadenza', extra: 'foto in più' }
      const labels = guided ? used.map((p, i) => `Foto ${i} (confezione ${p.item_no}, ${roleName[p.role ?? 'extra'] ?? 'foto'}):`) : undefined
      const text = prompt(images.length, s.kind, todayRome(), known, guided)
      let res = await askGemini(key as string, s.created_by, images, text, SCHEMA, 'leggero', labels)
      if (res.kind === 'badkey') {
        await setSession(sessionId, { status: 'errore', error: res.message })
        return void await notify(s.created_by, '🔑 La chiave Gemini non funziona', 'Controllala o sostituiscila in Altro, poi premi Riprova.')
      }
      if (res.kind === 'paused') {
        await setSession(sessionId, { status: 'in_pausa', resume_at: res.resumeAt.toISOString(), error: res.message })
        if (res.message.startsWith('Gemini ha mangiato') && !String(s.error ?? '').startsWith('Gemini ha mangiato')) await notify(s.created_by, '😵 Gemini ha fatto indigestione', 'Ho finito la quota gratuita di oggi: finisco di leggere la spesa appena si libera.')
        return
      }

      // casi difficili: un secondo parere dal modello "pro", se ha ancora quota
      let items: AiItem[] = Array.isArray(res.data.items) ? res.data.items : []
      // secondo parere solo se c'è tempo (la funzione ha un tempo massimo) e serve davvero
      if (items.some(i => i.confidence === 'bassa') && Date.now() - started < 45_000) {
        const pro = await askGemini(key as string, s.created_by, images, text, SCHEMA, 'pro', labels)
        if (pro.kind === 'ok' && Array.isArray(pro.data.items) && pro.data.items.length) { res = pro; items = pro.data.items }
      }

      const today = todayRome()
      const rows = items.filter(i => i && typeof i.name === 'string' && i.name.trim()).map(i => {
        // memoria della casa: stesso nome+marca, oppure stesso nome
        // memoria della casa: stesso nome+marca (esatta) oppure solo stesso nome (vale solo per categoria, posto e durata)
        const exact = mem.find(x => x.key === memKey(i.name, i.brand ?? ''))
        const m = exact ?? mem.find(x => x.name.toLowerCase() === i.name.trim().toLowerCase())
        const category = m?.category ?? (CATEGORIES.includes(i.category) ? i.category : 'altro')
        let expires = validDate(i.expires_on)
        let source = i.expiry_source === 'letta' && expires ? 'letta' : 'stimata'
        let note = (i.note ?? '').trim()
        if (source === 'stimata' && m?.typical_days) { expires = addDays(today, m.typical_days); note = `di solito in casa tua dura ${m.typical_days} giorni` }
        if (!expires) { expires = addDays(today, CATEGORY_DAYS[category]); source = 'stimata' }
        const idx = guided && Number.isInteger(i.item_no)
          ? used.map((p, n) => (p.item_no === i.item_no ? n : -1)).filter(n => n >= 0)
          : (i.photos ?? []).filter(n => Number.isInteger(n) && n >= 0 && n < used.length)
        const frontOfItem = guided && Number.isInteger(i.item_no) ? used.findIndex(p => p.item_no === i.item_no && p.role === 'fronte') : -1
        const front = frontOfItem >= 0 ? frontOfItem : Number.isInteger(i.front_photo) && i.front_photo! >= 0 && i.front_photo! < used.length ? i.front_photo! : idx[0]
        return {
          session_id: sessionId,
          name: (exact?.name ?? i.name.trim()).slice(0, 80),
          brand: (exact?.brand ?? (i.brand ?? '').trim()).slice(0, 60),
          size: (i.size ?? '').trim().slice(0, 30),
          category,
          quantity: Math.min(99, Math.max(1, Math.round(Number(i.quantity) || 1))),
          location: m?.location ?? (['frigo', 'dispensa', 'freezer'].includes(i.location) ? i.location : 'dispensa'),
          expires_on: expires,
          expiry_source: source,
          confidence: ['alta', 'media', 'bassa'].includes(i.confidence) ? i.confidence : 'media',
          ai_note: note.slice(0, 120),
          price: null as number | null,
          price_source: null as string | null,
          photo_ids: idx.map(n => used[n].id),
          thumb_path: (front !== undefined ? used[front].thumb_path : null) ?? m?.thumb_path ?? null,
        }
      })
      await fillPrices(s.hub_id, rows)
      if (rows.length) {
        const { error } = await db.from('session_items').insert(rows)
        if (error) throw new Error('salvataggio voci: ' + error.message)
      }
      await db.from('session_photos').update({ processed: true }).in('id', used.map(p => p.id))
      await setSession(sessionId, { model_used: res.model, error: null })
    }
    // le foto grandi non servono più: via subito
    await db.storage.from('scansioni').remove(photos.map(p => p.path))

    const { count } = await db.from('session_photos').select('id', { count: 'exact', head: true }).eq('session_id', sessionId).eq('processed', false).eq('is_receipt', false)
    if ((count ?? 0) > 0) { await setSession(sessionId, { status: 'in_coda' }); await kick(sessionId) }
    else await finish(sessionId)
  } catch (e) {
    console.log('elaborazione', sessionId, (e as Error).message)
    // un intoppo si riprova una volta; se si ripete, ci si ferma per non sprecare quota
    const again = String(s.error ?? '').startsWith('Intoppo')
    await setSession(sessionId, again
      ? { status: 'errore', error: 'Qualcosa si è inceppato mentre leggevo le foto. Premi “Riprova”.' }
      : { status: 'in_coda', error: 'Intoppo temporaneo, riprovo tra poco.' })
  }
}

/** Scontrini: Gemini abbina le righe ai prodotti letti e ricava il prezzo di una confezione. */
async function readReceipts(sessionId: string, userId?: string) {
  const { data: rec } = await db.from('session_photos').select('id, path').eq('session_id', sessionId).eq('is_receipt', true).eq('processed', false)
  if (!rec?.length || !userId) return
  try {
    const { data: items } = await db.from('session_items').select('id, name, brand, size, quantity').eq('session_id', sessionId).eq('discarded', false).order('created_at')
    const { data: key } = await db.rpc('read_gemini_key', { p_user: userId })
    if (items?.length && key) {
      const images: string[] = []
      for (const r of rec.slice(0, 4)) {
        const { data } = await db.storage.from('scansioni').download(r.path)
        if (data) images.push(encodeBase64(new Uint8Array(await data.arrayBuffer())))
      }
      const list = items.map((it, i) => `${i}: ${it.name}${it.brand ? ` (${it.brand})` : ''}${it.size ? `, ${it.size}` : ''}, quantità ${Number(it.quantity)}`)
      const res = images.length ? await askGemini(key as string, userId, images, receiptPrompt(list), RECEIPT_SCHEMA, 'leggero') : null
      if (res?.kind === 'ok' && Array.isArray(res.data.prices)) {
        for (const p of res.data.prices as { index: number; unit_price: number }[]) {
          const it = items[p.index]
          const price = Math.round(Number(p.unit_price) * 100) / 100
          if (it && price > 0 && price < 500) await db.from('session_items').update({ price, price_source: 'scontrino' }).eq('id', it.id)
        }
      }
    }
  } catch (e) { console.log('scontrini', (e as Error).message) }
  await db.from('session_photos').update({ processed: true }).in('id', rec.map(r => r.id))
  await db.storage.from('scansioni').remove(rec.map(r => r.path))
}

/** Fine: unisce i doppioni tra un gruppo di foto e l'altro e passa alla revisione. */
async function finish(sessionId: string) {
  const { data: sess } = await db.from('shopping_sessions').select('created_by').eq('id', sessionId).maybeSingle()
  await readReceipts(sessionId, sess?.created_by)
  const { data: items } = await db.from('session_items').select('*').eq('session_id', sessionId).order('created_at')
  const norm = (x: string) => (x ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  const seen = new Map<string, Record<string, any>>()
  const drop: string[] = []
  for (const it of items ?? []) {
    const k = [norm(it.name), norm(it.brand), norm(it.size), it.expires_on, it.location].join('|')
    const first = seen.get(k)
    if (!first) { seen.set(k, it); continue }
    first.quantity = Number(first.quantity) + Number(it.quantity)
    first.photo_ids = [...new Set([...(first.photo_ids ?? []), ...(it.photo_ids ?? [])])]
    first.thumb_path = first.thumb_path ?? it.thumb_path
    if (first.price == null && it.price != null) { first.price = it.price; first.price_source = it.price_source }
    first._changed = true
    drop.push(it.id)
  }
  for (const it of seen.values()) if (it._changed) {
    await db.from('session_items').update({ quantity: it.quantity, photo_ids: it.photo_ids, thumb_path: it.thumb_path, price: it.price, price_source: it.price_source }).eq('id', it.id)
  }
  if (drop.length) await db.from('session_items').delete().in('id', drop)
  const n = (items?.length ?? 0) - drop.length
  await setSession(sessionId, { status: 'da_rivedere', resume_at: null, error: n ? null : 'Non ho trovato prodotti nelle foto 🤷 Riprova con foto più vicine e ben illuminate.' })
  if (sess?.created_by) {
    await notify(sess.created_by, n ? '🎉 La spesa è pronta!' : '🤷 Spesa letta, ma…',
      n ? `Ho trovato ${n} ${n === 1 ? 'prodotto' : 'prodotti'}. Dai un’occhiata e mettili via.` : 'Non ho trovato prodotti nelle foto. Riprova con foto più vicine.')
  }
}

/* ------------------------------------------------------------------ */
/*  Pulizia                                                            */
/* ------------------------------------------------------------------ */
async function dropSession(sessionId: string, keepUsedThumbs: boolean) {
  const { data: s } = await db.from('shopping_sessions').select('hub_id').eq('id', sessionId).maybeSingle()
  const { data: photos } = await db.from('session_photos').select('path, thumb_path').eq('session_id', sessionId)
  const scans = (photos ?? []).map(p => p.path)
  let thumbs = (photos ?? []).map(p => p.thumb_path).filter(Boolean) as string[]
  if (keepUsedThumbs && thumbs.length && s) {
    const { data: used } = await db.from('products').select('thumb_path').eq('hub_id', s.hub_id).in('thumb_path', thumbs)
    const keep = new Set((used ?? []).map(u => u.thumb_path))
    thumbs = thumbs.filter(t => !keep.has(t))
  }
  if (scans.length) await db.storage.from('scansioni').remove(scans)
  if (thumbs.length) await db.storage.from('miniature').remove(thumbs)
  await db.from('shopping_sessions').delete().eq('id', sessionId)
}

async function cron() {
  const now = Date.now()
  const ago = (ms: number) => new Date(now - ms).toISOString()
  // 1. sessioni da (ri)prendere
  const { data: todo } = await db.from('shopping_sessions').select('id')
    .or(`and(status.eq.in_coda,updated_at.lt.${ago(90_000)}),and(status.eq.in_pausa,resume_at.lte.${new Date().toISOString()}),and(status.eq.elaborazione,updated_at.lt.${ago(240_000)})`)
    .limit(10)
  for (const t of todo ?? []) await kick(t.id)
  // 2. pulizia: confermate da più di un giorno, annullate, abbandonate
  const { data: old } = await db.from('shopping_sessions').select('id, status')
    .or(`and(status.eq.completata,updated_at.lt.${ago(86_400_000)}),status.eq.annullata,and(status.eq.raccolta,updated_at.lt.${ago(2 * 86_400_000)}),and(status.eq.errore,updated_at.lt.${ago(7 * 86_400_000)}),and(status.eq.da_rivedere,updated_at.lt.${ago(30 * 86_400_000)})`)
    .limit(20)
  for (const o of old ?? []) await dropSession(o.id, o.status === 'completata')
  return { ripresi: todo?.length ?? 0, puliti: old?.length ?? 0 }
}

/* ------------------------------------------------------------------ */
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST' }, 405)
  let body: { action?: string; session_id?: string } = {}
  try { body = await req.json() } catch { /* vuoto */ }

  const internal = !!req.headers.get('x-cron-secret') && req.headers.get('x-cron-secret') === await cronSecret()
  if (internal) {
    if (body.action === 'cron') return json(await cron())
    if (body.action === 'process' && body.session_id) { EdgeRuntime.waitUntil(processSession(body.session_id)); return json({ ok: true }, 202) }
    return json({ error: 'azione sconosciuta' }, 400)
  }

  // chiamate dall'app: serve l'utente collegato e che faccia parte dell'hub
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: u } = await db.auth.getUser(token)
  if (!u?.user) return json({ error: 'Serve l’accesso' }, 401)
  if (!body.session_id) return json({ error: 'session_id mancante' }, 400)
  const { data: s } = await db.from('shopping_sessions').select('id, hub_id, status, created_by').eq('id', body.session_id).maybeSingle()
  if (!s) return json({ error: 'Sessione non trovata' }, 404)
  const { data: m } = await db.from('hub_members').select('user_id').eq('hub_id', s.hub_id).eq('user_id', u.user.id).maybeSingle()
  if (!m) return json({ error: 'Sessione non trovata' }, 404)

  if (body.action === 'invia') {
    if (!['raccolta', 'in_pausa', 'errore', 'in_coda'].includes(s.status)) return json({ ok: true, status: s.status })
    await setSession(s.id, { status: 'in_coda', resume_at: null, error: null })
    EdgeRuntime.waitUntil(processSession(s.id))
    return json({ ok: true, status: 'in_coda' })
  }
  if (body.action === 'annulla') {
    if (s.status === 'elaborazione') return json({ error: 'Sto leggendo le foto proprio ora: riprova tra un minuto.' }, 409)
    await dropSession(s.id, false)
    return json({ ok: true })
  }
  return json({ error: 'azione sconosciuta' }, 400)
})
