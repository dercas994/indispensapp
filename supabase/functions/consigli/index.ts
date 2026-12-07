// Indispensapp — consigli del barattolo.
//   POST { action: 'freezer', product_id }  (utente) → { suitable, days, tip, source }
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

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    suitable: { type: 'BOOLEAN' },
    days: { type: 'INTEGER' },
    tip: { type: 'STRING' },
  },
  required: ['suitable', 'days', 'tip'],
}

async function askGemini(key: string, userId: string, text: string) {
  const nowIso = new Date().toISOString()
  const [{ data: models }, { data: ex }] = await Promise.all([
    db.from('ai_models').select('model').eq('enabled', true).eq('tier', 'leggero').order('rank', { ascending: false }), // per i consigli: prima il più leggero
    db.from('ai_quota_exhausted').select('model').eq('user_id', userId).gt('until', nowIso),
  ])
  const blocked = new Set((ex ?? []).map(e => e.model))
  for (const { model } of (models ?? []) as { model: string }[]) {
    if (blocked.has(model)) continue
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: { temperature: 0.3, responseMimeType: 'application/json', responseSchema: SCHEMA, maxOutputTokens: 400 },
        }),
        signal: AbortSignal.timeout(20_000),
      })
      if (r.status === 429 || r.status === 404) continue
      if (!r.ok) return null
      const j = await r.json()
      const out = JSON.parse((j.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join(''))
      if (typeof out.days === 'number' && typeof out.suitable === 'boolean') return out as { suitable: boolean; days: number; tip: string }
    } catch { /* prova il prossimo */ }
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
      if (a) return json({ suitable: a.suitable, days: Math.max(a.suitable ? 7 : 0, Math.min(730, Math.round(a.days))) || 30, tip: String(a.tip).slice(0, 200), source: 'ia' })
    }
    return json({ suitable: okDefault, days: okDefault ? daysDefault : 30, tip: tipDefault, source: 'tabella' })
  }
  return json({ error: 'azione sconosciuta' }, 400)
})
