// Indispensapp — consigli del barattolo.
//   POST { action: 'freezer', product_id }  (utente) → { suitable, days, tip, source }
//   POST { action: 'aperto',  product_id }  (utente) → { days, tip, source }   quanto dura dopo l'apertura
//   POST { action: 'ricette', hub_id }      (utente) → { recipes: [...] }      cosa cucino con quello che scade
// Usa la chiave Gemini dell'utente (modelli leggeri in cascata); se non c'è o non risponde,
// usa una tabella di durate tipiche per categoria.
import { createClient } from 'npm:@supabase/supabase-js@2'

const URL_ = Deno.env.get('SUPABASE_URL')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const db = createClient(URL_, SERVICE, { auth: { persistSession: false } })
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// giorni tipici in freezer domestico (-18 °C) per categoria
const FREEZER_DAYS: Record<string, [boolean, number, string]> = {
  latticini: [true, 60, 'Il latte si separa un po’: scongelalo in frigo e agitalo bene.'],
  formaggi: [true, 90, 'Meglio i formaggi duri o grattugiati: quelli freschi diventano granulosi.'],
  uova: [false, 0, 'Le uova col guscio non si congelano: si rompono. Sgusciate e sbattute sì.'],
  carne: [true, 180, 'Dividila in porzioni piatte nel sacchetto: si scongela prima e meglio.'],
  pesce: [true, 120, 'Scongelalo in frigo la sera prima, mai a temperatura ambiente.'],
  salumi: [true, 60, 'Separa le fette con carta forno così ne prendi solo quante servono.'],
  frutta: [true, 240, 'Tagliala a pezzi: perfetta per frullati e dolci.'],
  verdura: [true, 240, 'Sbollentala 2 minuti prima di congelarla: resta più bella.'],
  pronti: [true, 90, 'Porzioni singole in contenitori: le scongeli quando servono.'],
  surgelati: [true, 180, 'Già surgelato: segui la data sulla confezione.'],
  pane: [true, 90, 'Affettalo prima: tosti una fetta direttamente da congelata.'],
  pasta: [true, 60, 'La pasta fresca si cuoce direttamente da congelata.'],
  scatolame: [false, 0, 'Le scatolette stanno benissimo in dispensa, non serve congelarle.'],
  dolci: [true, 90, 'Avvolgili bene nella pellicola per non prendere odori.'],
  condimenti: [true, 90, 'Sughi e pesto nei cubetti per il ghiaccio: porzioni già pronte.'],
  bevande: [false, 0, 'Le bevande in freezer rischiano di esplodere. Meglio di no!'],
  altro: [true, 90, 'Sacchetto ben chiuso, togliendo più aria possibile.'],
}

// giorni tipici dopo l'apertura per categoria
const OPEN_DAYS: Record<string, [boolean, number, string]> = {
  latticini: [true, 3, 'Aperto va in frigo e si consuma presto.'], formaggi: [true, 7, 'Avvolgilo bene così non si secca.'],
  uova: [true, 2, 'Sgusciate vanno usate subito.'], carne: [true, 1, 'Carne aperta: oggi o domani.'], pesce: [true, 1, 'Pesce aperto: entro domani.'],
  salumi: [true, 4, 'Richiudi bene la vaschetta.'], frutta: [true, 3, ''], verdura: [true, 3, ''], pronti: [true, 2, ''], surgelati: [true, 1, 'Scongelato non si ricongela.'],
  pane: [false, 4, 'In un sacchetto di carta resta più buono.'], pasta: [false, 180, 'Chiudi il pacco con una molletta.'],
  scatolame: [true, 3, 'Travasalo in un contenitore, non lasciarlo nella latta.'], dolci: [false, 20, 'Chiudi bene la confezione.'],
  condimenti: [true, 30, 'Molti vanno in frigo dopo l’apertura: controlla l’etichetta.'], bevande: [true, 4, ''], altro: [false, 14, ''],
}
const OPEN_SCHEMA = { type: 'OBJECT', properties: { days: { type: 'INTEGER' }, fridge: { type: 'BOOLEAN' }, tip: { type: 'STRING' } }, required: ['days', 'fridge', 'tip'] }
const RECIPES_SCHEMA = {
  type: 'OBJECT',
  properties: {
    recipes: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' }, minutes: { type: 'INTEGER' }, why: { type: 'STRING' },
          uses: { type: 'ARRAY', items: { type: 'STRING' } }, buy: { type: 'ARRAY', items: { type: 'STRING' } }, steps: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['title', 'minutes', 'uses', 'buy', 'steps'],
      },
    },
  },
  required: ['recipes'],
}
const addDaysIso = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    suitable: { type: 'BOOLEAN' },
    days: { type: 'INTEGER' },
    tip: { type: 'STRING' },
  },
  required: ['suitable', 'days', 'tip'],
}

async function askGemini(key: string, userId: string, text: string, schema: unknown = SCHEMA, maxTokens = 4096): Promise<Record<string, any> | null> {
  const nowIso = new Date().toISOString()
  const [{ data: models }, { data: ex }] = await Promise.all([
    db.from('ai_models').select('model').eq('enabled', true).eq('tier', 'leggero').order('rank', { ascending: false }), // per i consigli: prima il più leggero
    db.from('ai_quota_exhausted').select('model').eq('user_id', userId).gt('until', nowIso),
  ])
  const blocked = new Set((ex ?? []).map(e => e.model))
  for (const { model } of (models ?? []) as { model: string }[]) {
    if (blocked.has(model)) continue
    for (const thinking of [true, false]) try {
      const generationConfig: Record<string, unknown> = { temperature: 0.4, responseMimeType: 'application/json', responseSchema: schema, maxOutputTokens: maxTokens }
      if (thinking) generationConfig.thinkingConfig = { thinkingLevel: 'low' }
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text }] }], generationConfig }),
        signal: AbortSignal.timeout(45_000),
      })
      if (r.status === 429 || r.status === 404) break
      const j = await r.json()
      if (r.status === 400 && thinking && /thinking/i.test(JSON.stringify(j))) continue
      if (!r.ok) break
      const out = JSON.parse((j.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join(''))
      if (out && typeof out === 'object') return out as Record<string, any>
      break
    } catch { break /* prova il prossimo modello */ }
  }
  return null
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  let body: Record<string, any> = {}
  try { body = await req.json() } catch { /* vuoto */ }
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: u } = await db.auth.getUser(token)
  if (!u?.user) return json({ error: 'Serve l’accesso' }, 401)

  if (body.action === 'freezer') {
    const { data: p } = await db.from('products').select('hub_id, name, brand, size, category').eq('id', body.product_id).maybeSingle()
    if (!p) return json({ error: 'Prodotto non trovato' }, 404)
    const { data: m } = await db.from('hub_members').select('user_id').eq('hub_id', p.hub_id).eq('user_id', u.user.id).maybeSingle()
    if (!m) return json({ error: 'Prodotto non trovato' }, 404)

    const [okDefault, daysDefault, tipDefault] = FREEZER_DAYS[p.category] ?? FREEZER_DAYS.altro
    const { data: key } = await db.rpc('read_gemini_key', { p_user: u.user.id })
    if (key) {
      const prompt = `Sei il barattolo di "Indispensapp", app italiana simpatica per la dispensa.
Prodotto: "${p.name}"${p.brand ? `, marca ${p.brand}` : ''}${p.size ? `, formato ${p.size}` : ''} (categoria: ${p.category}).
Lo vogliono mettere nel freezer di casa (-18 °C) oggi.
- suitable: false se congelarlo è sconsigliato (es. uova col guscio, insalata, yogurt, bevande gassate, maionese), altrimenti true.
- days: per quanti giorni al massimo conviene tenerlo in freezer mantenendo una buona qualità (0 se non adatto). Sii prudente.
- tip: un consiglio pratico in italiano su come congelarlo o scongelarlo, massimo 140 caratteri, tono simpatico.`
      const a = await askGemini(key as string, u.user.id, prompt)
      if (a && typeof a.days === 'number' && typeof a.suitable === 'boolean') return json({ suitable: a.suitable, days: Math.max(a.suitable ? 7 : 0, Math.min(730, Math.round(a.days))) || 30, tip: String(a.tip).slice(0, 200), source: 'ia' })
    }
    return json({ suitable: okDefault, days: okDefault ? daysDefault : 30, tip: tipDefault, source: 'tabella' })
  }
  if (body.action === 'aperto') {
    const { data: p } = await db.from('products').select('hub_id, name, brand, size, category, location, expires_on').eq('id', body.product_id).maybeSingle()
    if (!p) return json({ error: 'Prodotto non trovato' }, 404)
    const { data: m } = await db.from('hub_members').select('user_id').eq('hub_id', p.hub_id).eq('user_id', u.user.id).maybeSingle()
    if (!m) return json({ error: 'Prodotto non trovato' }, 404)
    const key = (p.name.trim() + '|' + (p.brand ?? '').trim()).replace(/\s+/g, ' ').toLowerCase()
    const { data: memo } = await db.from('product_memory').select('open_days').eq('hub_id', p.hub_id).eq('key', key).maybeSingle()
    if (memo?.open_days) return json({ days: memo.open_days, tip: '', source: 'memoria' })
    const [ok, d, t] = OPEN_DAYS[p.category] ?? OPEN_DAYS.altro
    let out = { days: d, tip: t, source: 'tabella', keep: ok }
    const { data: k } = await db.rpc('read_gemini_key', { p_user: u.user.id })
    if (k) {
      const a = await askGemini(k as string, u.user.id, `Prodotto alimentare: "${p.name}"${p.brand ? `, marca ${p.brand}` : ''}${p.size ? `, formato ${p.size}` : ''} (categoria ${p.category}), appena APERTO e conservato in ${p.location === 'dispensa' ? 'dispensa (o in frigo se va messo in frigo dopo l\'apertura)' : p.location}.
- days: entro quanti giorni dall'apertura va consumato, in modo prudente (es. latte fresco 3, passata 4, tonno in scatola travasato 2, biscotti 20, pasta secca 180).
- fridge: true se dopo l'apertura va messo in frigo.
- tip: consiglio brevissimo in italiano (max 110 caratteri), tono simpatico.`, OPEN_SCHEMA, 4096)
      if (a && typeof a.days === 'number' && a.days > 0) out = { days: Math.min(365, Math.round(a.days)), tip: String(a.tip ?? '').slice(0, 160), source: 'ia', keep: !!a.fridge }
    }
    await db.from('product_memory').update({ open_days: out.days }).eq('hub_id', p.hub_id).eq('key', key)
    return json({ days: out.days, tip: out.tip, source: out.source, fridge: out.keep })
  }

  if (body.action === 'ricette') {
    const { data: m } = await db.from('hub_members').select('user_id').eq('hub_id', body.hub_id).eq('user_id', u.user.id).maybeSingle()
    if (!m) return json({ error: 'Hub non trovato' }, 404)
    const { data: prods } = await db.from('products').select('name, expires_on, location').eq('hub_id', body.hub_id).eq('status', 'attivo').order('expires_on', { nullsFirst: false }).limit(60)
    const list = prods ?? []
    if (!list.length) return json({ recipes: [], message: 'La dispensa è vuota: niente da cucinare (per ora) 🫙' })
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date())
    const soon = list.filter(p => p.expires_on && p.expires_on <= addDaysIso(today, 4)).map(p => p.name)
    const rest = list.filter(p => !soon.includes(p.name)).map(p => p.name)
    const { data: k } = await db.rpc('read_gemini_key', { p_user: u.user.id })
    if (!k) return json({ recipes: [], message: 'Per le ricette serve la chiave Gemini: collegala in Altro.' })
    const a = await askGemini(k as string, u.user.id, `Sei il barattolo di "Indispensapp". Proponi 3 ricette casalinghe italiane, semplici e veloci, per usare SOPRATTUTTO i prodotti che stanno per scadere.
Stanno per scadere: ${soon.length ? soon.join(', ') : '(niente di urgente: usa quello che c\'è)'}.
Ci sono anche: ${rest.slice(0, 40).join(', ') || 'poco altro'}.
Si possono dare per scontati olio, sale, pepe, acqua, zucchero, farina. Usa il meno possibile ingredienti da comprare.
Per ogni ricetta: title (nome simpatico ma chiaro), minutes (tempo totale), uses (prodotti della dispensa usati, scritti come sopra), buy (ingredienti da comprare, anche vuoto), steps (3-6 passi brevi in italiano), why (una frase simpatica su perché salva la dispensa).`, RECIPES_SCHEMA, 8192)
    if (!a || !Array.isArray(a.recipes)) return json({ recipes: [], message: 'Il barattolo non ha idee in questo momento (Gemini non risponde). Riprova tra poco.' })
    return json({ recipes: a.recipes.slice(0, 3), soon })
  }

  return json({ error: 'azione sconosciuta' }, 400)
})
