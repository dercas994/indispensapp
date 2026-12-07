import { useMemo, useState } from 'react'
import { useProducts } from '../lib/useProducts'
import type { Hub, Product } from '../lib/types'
import { categoryOf } from '../lib/categories'
import { addDays, expiryLabel, formatDate, parseISO, toISO, todayISO, urgency } from '../lib/dates'
import ProductSheet from './ProductSheet'
import MonthStats from './MonthStats'

const WEEKDAYS = ['L', 'M', 'M', 'G', 'V', 'S', 'D']

export default function CalendarView({ hub }: { hub: Hub }) {
  const { items } = useProducts(hub.id)
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [day, setDay] = useState<string | null>(null)
  const [editing, setEditing] = useState<Product | null>(null)

  const byDay = useMemo(() => {
    const m = new Map<string, Product[]>()
    for (const p of items ?? []) if (p.expires_on) m.set(p.expires_on, [...(m.get(p.expires_on) ?? []), p])
    return m
  }, [items])

  const cells = useMemo(() => {
    const first = new Date(month)
    const offset = (first.getDay() + 6) % 7 // lunedì = 0
    const start = new Date(first); start.setDate(1 - offset)
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d })
  }, [month])

  const today = todayISO()
  const expired = (items ?? []).filter(p => p.expires_on && p.expires_on < today)
  const next = (items ?? []).filter(p => p.expires_on && p.expires_on >= today && p.expires_on <= addDays(today, 14))
  const shift = (n: number) => setMonth(m => new Date(m.getFullYear(), m.getMonth() + n, 1))
  const dayList = day ? byDay.get(day) ?? [] : []

  return (
    <section>
      <div className="card calendar">
        <div className="cal-head">
          <button className="icon" onClick={() => shift(-1)} aria-label="Mese precedente">‹</button>
          <b>{month.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}</b>
          <button className="icon" onClick={() => shift(1)} aria-label="Mese successivo">›</button>
        </div>
        <div className="cal-grid">
          {WEEKDAYS.map((w, i) => <span key={i} className="cal-wd">{w}</span>)}
          {cells.map(d => {
            const iso = toISO(d)
            const list = byDay.get(iso) ?? []
            const worst = list.length ? urgency(iso) : 'nessuna'
            return (
              <button key={iso} className={['cal-day', d.getMonth() !== month.getMonth() ? 'out' : '', iso === today ? 'today' : '', iso === day ? 'sel' : '', list.length ? 'has u-' + worst : ''].join(' ')}
                onClick={() => setDay(iso === day ? null : iso)}>
                <span>{d.getDate()}</span>
                {list.length > 0 && <i>{list.length}</i>}
              </button>
            )
          })}
        </div>
      </div>

      {day && (
        <div className="card">
          <h3>{formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
          {dayList.length === 0 ? <p className="muted">Niente scade questo giorno. Giornata tranquilla 😌</p> : <List items={dayList} onOpen={setEditing} />}
        </div>
      )}

      {expired.length > 0 && (
        <div className="card">
          <h3>Già scaduti</h3>
          <p className="muted">Controlla, annusa, decidi. Con coraggio.</p>
          <List items={expired} onOpen={setEditing} />
        </div>
      )}

      <div className="card">
        <h3>Prossimi 14 giorni</h3>
        {next.length === 0 ? <p className="muted">Nessuna scadenza in arrivo. Sei sicuro di aver segnato tutto? 🤨</p> : <List items={next} onOpen={setEditing} />}
      </div>

      <h3 className="section-title">Com’è andato il mese</h3>
      <MonthStats hub={hub} />

      {editing && <ProductSheet hub={hub} product={editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

function List({ items, onOpen }: { items: Product[]; onOpen: (p: Product) => void }) {
  return (
    <ul className="mini-list">
      {items.map(p => (
        <li key={p.id} className={'u-' + urgency(p.expires_on)}>
          <button onClick={() => onOpen(p)}>
            <span>{categoryOf(p.category).emoji}</span>
            <b>{p.name}</b>
            <span className="badge">{p.expires_on && parseISO(p.expires_on) ? expiryLabel(p.expires_on) : ''}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
