import { useCallback, useEffect, useState } from 'react'
import { supabase, niceError } from '../lib/supabase'
import type { Hub } from '../lib/types'
import { queueState, subscribe, waitFor } from '../lib/uploader'
import Camera from './Camera'
import Review from './Review'
import ShoppingList from './ShoppingList'
import { toast } from './Toast'
import Mascot from './Mascot'
import { IconCamera } from './Icons'
import { pushState } from '../lib/push'

export interface ShopSession {
  id: string; hub_id: string; created_by: string; kind: 'singoli' | 'cumulativa'
  status: 'raccolta' | 'in_coda' | 'elaborazione' | 'in_pausa' | 'da_rivedere' | 'completata' | 'annullata' | 'errore'
  error: string | null; resume_at: string | null; created_at: string; updated_at: string
}

/** Chiama la funzione nel cloud e restituisce un errore leggibile. */
async function callFn(body: Record<string, unknown>) {
  const { error } = await supabase.functions.invoke('elabora-spesa', { body })
  if (!error) return null
  try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) return new Error(j.error) } catch { /* niente */ }
  return error
}

const ACTIVE = ['raccolta', 'in_coda', 'elaborazione', 'in_pausa', 'da_rivedere', 'errore']

const WAITING = [
  'Sto decifrando le date scritte in microscopico… 🔍',
  'Il barattolo sta leggendo le etichette con gli occhiali 🤓',
  'Confronto fronti e retri, come un detective della dispensa 🕵️',
  'Conto le uova. Tutte. Una per una 🥚',
]

export default function Shopping({ hub, onGoSettings }: { hub: Hub; onGoSettings: () => void }) {
  const [me, setMe] = useState('')
  const [hint, setHint] = useState<string | null | undefined>(undefined)
  const [sessions, setSessions] = useState<ShopSession[] | null>(null)
  const [camera, setCamera] = useState<ShopSession | null>(null)
  const [review, setReview] = useState<ShopSession | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase.from('shopping_sessions').select('*').eq('hub_id', hub.id).in('status', ACTIVE).order('created_at', { ascending: false })
    setSessions((data ?? []) as ShopSession[])
  }, [hub.id])

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setMe(data.user?.id ?? ''))
    supabase.rpc('gemini_key_hint').then(({ data }) => setHint((data as string | null) ?? null))
    load()
    const ch = supabase.channel('sessioni-' + hub.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_sessions', filter: `hub_id=eq.${hub.id}` }, payload => {
        const n = payload.new as ShopSession | undefined
        if (n?.status === 'da_rivedere' && (payload.old as ShopSession | undefined)?.status !== 'da_rivedere') toast('La spesa è pronta da controllare! 🎉')
        load()
      })
      .subscribe()
    const t = setInterval(load, 20000)
    return () => { supabase.removeChannel(ch); clearInterval(t) }
  }, [hub.id, load])

  async function start(kind: 'singoli' | 'cumulativa') {
    setBusy(true)
    const { data, error } = await supabase.from('shopping_sessions').insert({ hub_id: hub.id, created_by: me, kind }).select().single()
    setBusy(false)
    if (error) { toast(niceError(error)); return }
    await load()
    setCamera(data as ShopSession)
  }

  if (camera) return <Camera sessionId={camera.id} hubId={hub.id} kind={camera.kind} onClose={() => { setCamera(null); load() }} />
  if (review) return <Review session={review} hub={hub} onClose={() => { setReview(null); load() }} />

  const mine = (sessions ?? []).filter(s => s.status === 'raccolta' && s.created_by === me)

  return (
    <section>
      <ShoppingList hub={hub} />

      {(sessions ?? []).map(s => (
        <SessionCard key={s.id} s={s} me={me} onCamera={() => setCamera(s)} onReview={() => setReview(s)} onChanged={load} />
      ))}

      {hint === null && (
        <div className="card">
          <h3>Prima collega Gemini</h3>
          <p>Per leggere le foto serve la <b>tua</b> chiave Gemini (gratuita). Si collega una volta sola e vale su tutti i tuoi dispositivi.</p>
          <button className="btn primary" onClick={onGoSettings}>Collega la chiave</button>
        </div>
      )}

      {mine.length === 0 && (
        <div className="card hero">
          <Mascot mood="saluta" size={110} className="bob" />
          <h2 className="brand">Nuova spesa</h2>
          <p>Scatti a raffica, premi <b>Invia spesa</b> e vai a fare altro: il barattolo legge le etichette nel cloud e tu controlli solo la lista. Fotografa anche lo <b>scontrino</b> (tasto 🧾) e saprà i prezzi.</p>
          <div className="choice">
            <button className="btn primary" disabled={busy || !hint} onClick={() => start('singoli')}>
              Prodotto per prodotto<small>fronte + data, la più precisa</small>
            </button>
            <button className="btn" disabled={busy || !hint} onClick={() => start('cumulativa')}>
              Foto cumulativa<small>tutta la spesa in 1-2 foto, date stimate</small>
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function SessionCard({ s, me, onCamera, onReview, onChanged }:
  { s: ShopSession; me: string; onCamera: () => void; onReview: () => void; onChanged: () => void }) {
  const [counts, setCounts] = useState<{ total: number; done: number; items: number } | null>(null)
  const [q, setQ] = useState(queueState(s.id))
  const [sending, setSending] = useState(false)
  const [joke] = useState(() => WAITING[Math.floor(Math.random() * WAITING.length)])
  const mine = s.created_by === me

  useEffect(() => subscribe(() => setQ(queueState(s.id))), [s.id])
  useEffect(() => {
    let alive = true
    const get = async () => {
      const [a, b, c] = await Promise.all([
        supabase.from('session_photos').select('id', { count: 'exact', head: true }).eq('session_id', s.id),
        supabase.from('session_photos').select('id', { count: 'exact', head: true }).eq('session_id', s.id).eq('processed', true),
        supabase.from('session_items').select('id', { count: 'exact', head: true }).eq('session_id', s.id).eq('discarded', false),
      ])
      if (alive) setCounts({ total: a.count ?? 0, done: b.count ?? 0, items: c.count ?? 0 })
    }
    get()
    const t = ['in_coda', 'elaborazione', 'raccolta'].includes(s.status) ? setInterval(get, 4000) : undefined
    return () => { alive = false; if (t) clearInterval(t) }
  }, [s.id, s.status, q.done])

  async function send() {
    setSending(true)
    if (queueState(s.id).pending > 0) { toast('Aspetto che finiscano di caricarsi le foto… ☁️'); await waitFor(s.id) }
    const error = await callFn({ action: 'invia', session_id: s.id })
    setSending(false)
    if (error) { toast(niceError(error)); return }
    const ps = await pushState()
    toast(ps === 'on' ? 'Spesa inviata! Vai pure a fare altro, ti avviso io 😎' : 'Spesa inviata! Attiva le notifiche in Altro per sapere quando è pronta.')
    onChanged()
  }
  async function cancel() {
    if (!confirm('Annullare questa spesa? Le foto verranno cancellate.')) return
    const error = await callFn({ action: 'annulla', session_id: s.id })
    if (error) toast(niceError(error)); else onChanged()
  }

  const when = new Date(s.created_at).toLocaleString('it-IT', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
  const title = s.kind === 'cumulativa' ? 'Spesa con foto cumulativa' : 'Spesa prodotto per prodotto'

  return (
    <div className={'card session st-' + s.status}>
      <div className="session-head"><h3>{title}</h3><small className="muted">{when}</small></div>

      {s.status === 'raccolta' && (
        <>
          <p>{counts?.total ?? 0} foto caricate{q.pending ? ` · ${q.pending} in caricamento ☁️` : ''}{q.failed ? ` · ⚠️ ${q.failed} non riuscite` : ''}.</p>
          {mine ? (
            <div className="row-actions">
              <button className="btn" onClick={onCamera}><IconCamera size={20} /> Scatta ancora</button>
              <button className="btn primary" disabled={sending || ((counts?.total ?? 0) === 0 && q.pending === 0)} onClick={send}>{sending ? 'Invio…' : '✈️ Invia spesa'}</button>
              <button className="btn small ghost danger" onClick={cancel}>Annulla</button>
            </div>
          ) : <p className="muted">La sta facendo un altro membro dell’hub.</p>}
          {q.pending > 0 && <p className="fineprint">Tieni aperta l’app finché le foto non sono caricate.</p>}
        </>
      )}

      {(s.status === 'in_coda' || s.status === 'elaborazione') && (
        <>
          <div className="working"><Mascot mood="felice" size={64} className="bob" /><p>{joke}</p></div>
          <div className="progress"><i style={{ width: `${counts && counts.total ? Math.round(100 * counts.done / counts.total) : 5}%` }} /></div>
          <p className="muted">{counts ? `Lette ${counts.done} foto su ${counts.total}` : 'Avvio…'}. Puoi chiudere l’app: continuo nel cloud.</p>
        </>
      )}

      {s.status === 'in_pausa' && (
        <>
          <div className="working"><Mascot mood="sonno" size={64} /><p>{s.error ?? 'In pausa.'}</p></div>
          {s.resume_at && <p className="muted">Riprendo da solo verso le {new Date(s.resume_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.</p>}
          <div className="row-actions">
            {(counts?.items ?? 0) > 0 && <button className="btn primary" onClick={onReview}>Rivedi i {counts!.items} già letti</button>}
            {mine && <button className="btn small" onClick={send}>Riprova ora</button>}
          </div>
        </>
      )}

      {s.status === 'errore' && (
        <>
          <p className="error">{s.error ?? 'Qualcosa è andato storto.'}</p>
          {mine && <div className="row-actions">
            <button className="btn" onClick={send}>Riprova</button>
            <button className="btn small ghost danger" onClick={cancel}>Annulla</button>
          </div>}
        </>
      )}

      {s.status === 'da_rivedere' && (
        <>
          <div className="working"><Mascot mood={s.error ? 'sbadato' : 'festa'} size={64} /><p>{s.error ?? `Pronta! Ho trovato ${counts?.items ?? '…'} prodotti. Controlla e metti via.`}</p></div>
          <div className="row-actions">
            <button className="btn primary" onClick={onReview}>Controlla la lista</button>
            {mine && (counts?.items ?? 0) === 0 && <button className="btn small ghost danger" onClick={cancel}>Elimina</button>}
          </div>
        </>
      )}
    </div>
  )
}
