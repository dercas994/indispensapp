import { useMemo, useState, type ReactNode } from 'react'
import { supabase, niceError } from '../lib/supabase'
import { useProducts } from '../lib/useProducts'
import type { Hub, Location, Product } from '../lib/types'
import { categoryOf } from '../lib/categories'
import { daysUntil, urgency } from '../lib/dates'
import { consumed, emptyPantry, thrown, urgentBanner } from '../lib/jokes'
import ProductSheet from './ProductSheet'
import { useThumbs } from '../lib/thumbs'
import Mascot, { type Mood } from './Mascot'
import { IconAll, IconCheck, IconFridge, IconMinus, IconPlus, IconSearch, IconShelf, IconSnow, IconTrash } from './Icons'
import { toast } from './Toast'
import InstallBanner from './InstallBanner'

type Filter = 'tutto' | Location

const PLACES: { id: Filter; label: string; icon: ReactNode }[] = [
  { id: 'tutto', label: 'Tutto', icon: <IconAll /> },
  { id: 'frigo', label: 'Frigo', icon: <IconFridge /> },
  { id: 'dispensa', label: 'Dispensa', icon: <IconShelf /> },
  { id: 'freezer', label: 'Freezer', icon: <IconSnow /> },
]

/** La "linguetta" con i giorni che mancano: il numero grande è la cosa da vedere subito. */
function Stub({ date, estimated }: { date: string | null; estimated: boolean }) {
  if (!date) return <span className="stub none"><b>—</b><small>senza data</small></span>
  const d = daysUntil(date)
  const [big, small] = d < 0 ? ['!', d === -1 ? 'scaduto ieri' : `scaduto da ${-d} gg`]
    : d === 0 ? ['oggi', 'scade'] : d === 1 ? ['1', 'giorno'] : d <= 99 ? [String(d), 'giorni'] : ['99+', 'giorni']
  return <span className="stub"><b>{big}</b><small>{small}{estimated ? ' ≈' : ''}</small></span>
}

export default function Pantry({ hub }: { hub: Hub }) {
  const { items, error } = useProducts(hub.id)
  const [filter, setFilter] = useState<Filter>('tutto')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Product | 'nuovo' | null>(null)
  const thumb = useThumbs((items ?? []).map(p => p.thumb_path))

  const counts = useMemo(() => {
    const c: Record<string, number> = { tutto: 0, frigo: 0, dispensa: 0, freezer: 0 }
    for (const p of items ?? []) { c.tutto++; c[p.location]++ }
    return c
  }, [items])

  const urgent = useMemo(() => {
    let expired = 0, soon = 0
    for (const p of items ?? []) {
      const u = urgency(p.expires_on)
      if (u === 'scaduto') expired++
      else if (u === 'oggi' || u === 'presto') soon++
    }
    return { expired, soon }
  }, [items])

  // la frase cambia solo quando cambia la situazione, non a ogni aggiornamento
  const mood: Mood = !items?.length ? 'sbadato' : urgent.expired ? 'panico' : urgent.soon ? 'preoccupato' : 'felice'
  const line = useMemo(() => (!items?.length ? emptyPantry() : urgentBanner(urgent.expired, urgent.soon)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mood, urgent.expired, urgent.soon, !items?.length])

  const shown = (items ?? []).filter(p =>
    (filter === 'tutto' || p.location === filter) &&
    (!query || (p.name + ' ' + p.brand).toLowerCase().includes(query.toLowerCase())))

  async function close(p: Product, status: 'consumato' | 'buttato') {
    const { error } = await supabase.from('products').update({ status }).eq('id', p.id)
    if (error) toast(niceError(error)); else toast(status === 'consumato' ? consumed() : thrown(), async () => {
      await supabase.from('products').update({ status: 'attivo' }).eq('id', p.id)
    })
  }
  async function minusOne(p: Product) {
    if (p.quantity <= 1) return close(p, 'consumato')
    const { error } = await supabase.from('products').update({ quantity: p.quantity - 1 }).eq('id', p.id)
    if (error) toast(niceError(error))
  }

  return (
    <section>
      <div className={'hero-talk mood-' + mood}>
        <Mascot mood={mood} size={96} className={mood === 'panico' ? 'shake' : 'bob'} />
        <div className="bubble">{items === null ? 'Apro gli sportelli…' : line}</div>
      </div>

      <InstallBanner />

      <div className="places">
        {PLACES.map(p => (
          <button key={p.id} className={`place place-${p.id}${filter === p.id ? ' on' : ''}`} onClick={() => setFilter(p.id)}>
            {p.icon}
            <b>{counts[p.id]}</b>
            <span>{p.label}</span>
          </button>
        ))}
      </div>

      {(items?.length ?? 0) > 6 && (
        <label className="search">
          <IconSearch size={20} />
          <input type="search" placeholder="Dov’è finito il pesto?" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
      )}

      {error && <p className="error">{error}</p>}
      {items && items.length === 0 && (
        <div className="empty">
          <button className="btn primary" onClick={() => setEditing('nuovo')}><IconPlus size={20} /> Aggiungi il primo prodotto</button>
          <p className="muted">Oppure vai su <b>Spesa</b> e fotografa tutto in un colpo.</p>
        </div>
      )}
      {items && items.length > 0 && shown.length === 0 && <p className="muted center">Qui non c’è niente. Proprio niente.</p>}

      <ul className="products">
        {shown.map(p => {
          const u = urgency(p.expires_on)
          const cat = categoryOf(p.category)
          const src = thumb(p.thumb_path)
          return (
            <li key={p.id} className={`product u-${u} loc-${p.location}`}>
              <button className="product-main" onClick={() => setEditing(p)}>
                {src ? <img className="thumb" src={src} alt="" /> : <span className="thumb emoji">{cat.emoji}</span>}
                <span className="product-text">
                  <b>{p.name}</b>
                  <small>{[p.brand, p.size].filter(Boolean).join(', ') || cat.label}</small>
                  <span className="qty-pill">×{Number(p.quantity)}</span>
                </span>
                <Stub date={p.expires_on} estimated={p.expiry_source === 'stimata'} />
              </button>
              <div className="product-actions">
                <button className="round" title="Ne ho usato uno" aria-label="Ne ho usato uno" onClick={() => minusOne(p)}><IconMinus size={18} /></button>
                <button className="round ok" title="Finito" aria-label="Finito" onClick={() => close(p, 'consumato')}><IconCheck size={18} /></button>
                <button className="round bad" title="Buttato" aria-label="Buttato" onClick={() => close(p, 'buttato')}><IconTrash size={18} /></button>
              </div>
            </li>
          )
        })}
      </ul>

      <button className="fab" onClick={() => setEditing('nuovo')} aria-label="Aggiungi prodotto"><IconPlus size={28} /></button>
      {editing && <ProductSheet hub={hub} product={editing === 'nuovo' ? null : editing}
        defaultLocation={filter === 'tutto' ? undefined : filter} onClose={() => setEditing(null)} />}
    </section>
  )
}
