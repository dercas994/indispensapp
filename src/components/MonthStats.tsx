import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Hub } from '../lib/types'
import { categoryOf } from '../lib/categories'
import { fmtQty } from '../lib/qty'
import Mascot, { type Mood } from './Mascot'

interface Ev { name: string; category: string; kind: 'consumato' | 'buttato' | 'congelato' | 'scongelato'; amount: number; price: number | null; created_at: string }

const eur = (n: number) => n.toLocaleString('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 })

/** Com'è andato il mese: mangiato contro buttato, cosa si butta di più, quanto si è salvato col freezer. */
export default function MonthStats({ hub }: { hub: Hub }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [events, setEvents] = useState<Ev[] | null>(null)

  useEffect(() => {
    const from = month.toISOString()
    const to = new Date(month.getFullYear(), month.getMonth() + 1, 1).toISOString()
    setEvents(null)
    supabase.from('product_events').select('name, category, kind, amount, price, created_at').eq('hub_id', hub.id)
      .gte('created_at', from).lt('created_at', to).then(({ data }) => setEvents((data ?? []) as Ev[]))
  }, [hub.id, month])

  const s = useMemo(() => {
    const eaten = (events ?? []).filter(e => e.kind === 'consumato').reduce((n, e) => n + Number(e.amount), 0)
    const thrown = (events ?? []).filter(e => e.kind === 'buttato').reduce((n, e) => n + Number(e.amount), 0)
    const frozen = (events ?? []).filter(e => e.kind === 'congelato').length
    const total = eaten + thrown
    const saved = total ? Math.round((eaten / total) * 100) : null
    const byName = new Map<string, { n: number; cat: string }>()
    for (const e of events ?? []) if (e.kind === 'buttato') {
      const k = e.name.trim(); const x = byName.get(k) ?? { n: 0, cat: e.category }; x.n += Number(e.amount); byName.set(k, x)
    }
    const worst = [...byName.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 3)
    const euro = (k: string) => (events ?? []).filter(e => e.kind === k && e.price != null).reduce((n, e) => n + Number(e.amount) * Number(e.price), 0)
    return { eaten, thrown, frozen, saved, worst, lostEur: euro('buttato'), usedEur: euro('consumato') }
  }, [events])

  const now = new Date()
  const isCurrent = month.getFullYear() === now.getFullYear() && month.getMonth() === now.getMonth()
  const shift = (n: number) => setMonth(m => new Date(m.getFullYear(), m.getMonth() + n, 1))

  let mood: Mood = 'sbadato', verdict = 'Ancora niente da contare: segna cosa mangi e cosa butti e a fine mese ti faccio la pagella.'
  if (s.saved !== null) {
    if (s.saved >= 95) { mood = 'festa'; verdict = 'Spreco quasi zero. Chi sei e cosa ne hai fatto dello sbadato?' }
    else if (s.saved >= 80) { mood = 'felice'; verdict = 'Bel mese! Qualcosa è scappato, ma niente drammi.' }
    else if (s.saved >= 60) { mood = 'preoccupato'; verdict = 'Si può fare meglio: guarda cosa finisce più spesso nel bidone.' }
    else { mood = 'panico'; verdict = 'Il bidone ha mangiato più di te. Proviamo col freezer?' }
  }

  return (
    <div className="card stats">
      <div className="cal-head">
        <button className="icon" onClick={() => shift(-1)} aria-label="Mese precedente">‹</button>
        <b>{month.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}</b>
        <button className="icon" onClick={() => shift(1)} disabled={isCurrent} aria-label="Mese successivo">›</button>
      </div>
      {events === null ? <p className="muted center">Conto…</p> : (
        <>
          <div className="working"><Mascot mood={mood} size={60} /><p>{verdict}</p></div>
          <div className="stat-row">
            <div className="stat good"><b>{fmtQty(s.eaten)}</b><span>mangiati</span></div>
            <div className="stat bad"><b>{fmtQty(s.thrown)}</b><span>buttati</span></div>
            <div className="stat ice"><b>{s.frozen}</b><span>salvati in freezer</span></div>
          </div>
          {s.saved !== null && (
            <div className="meter" aria-label={`${s.saved}% consumato`}>
              <i style={{ width: `${s.saved}%` }} />
              <span>{s.saved}% consumato, {100 - s.saved}% sprecato</span>
            </div>
          )}
          {(s.lostEur > 0 || s.usedEur > 0) && (
            <p className="euro">{s.lostEur > 0
              ? <>Nel bidone sono finiti circa <b>{eur(s.lostEur)}</b>{s.usedEur > 0 ? <> (e ne hai mangiati {eur(s.usedEur)})</> : null}.</>
              : <>Zero euro buttati, {eur(s.usedEur)} di roba mangiata. 💪</>}</p>
          )}
          {s.worst.length > 0 && (
            <>
              <h4>I più buttati</h4>
              <ul className="mini-list">
                {s.worst.map(([name, x]) => (
                  <li key={name}><span className="worst">{categoryOf(x.cat).emoji} <b>{name}</b> <span className="badge">×{fmtQty(x.n)}</span></span></li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  )
}
