import { useMemo, useState, type ReactNode } from 'react'
import { supabase, niceError } from '../lib/supabase'
import { useProducts } from '../lib/useProducts'
import type { Hub, Location, Product } from '../lib/types'
import { categoryOf } from '../lib/categories'
import { daysUntil, urgency } from '../lib/dates'
import { emptyPantry, urgentBanner } from '../lib/jokes'
import ProductSheet from './ProductSheet'
import { useThumbs } from '../lib/thumbs'
import Mascot, { type Mood } from './Mascot'
import { IconAll, IconCheck, IconFridge, IconMinus, IconPlus, IconSearch, IconShelf, IconSnow, IconThaw, IconTrash } from './Icons'
import UseSheet from './UseSheet'
import FreezeSheet from './FreezeSheet'
import { addToList, undoToast } from './actions'
import OpenedSheet from './OpenedSheet'
import RecipesSheet from './RecipesSheet'
import { fmtQty } from '../lib/qty'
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
  const [using, setUsing] = useState<Product | null>(null)
  const [freezing, setFreezing] = useState<Product | null>(null)
  const [opened, setOpened] = useState<Product | null>(null)
  const [recipes, setRecipes] = useState(false)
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

  async function useAll(p: Product, kind: 'consumato' | 'buttato') {
    const { data, error } = await supabase.rpc('use_product', { p_product: p.id, p_kind: kind, p_amount: null })
    if (error) { toast(niceError(error)); return }
    undoToast(data as string, kind === 'consumato' ? 'Finito! Spreco evitato 🎉' : 'Buttato. Lo segno nelle statistiche 🫣',
      { label: 'Ricompra', run: () => addToList(hub.id, p.name, p.category) })
  }
  async function thaw(p: Product) {
    const { data, error } = await supabase.rpc('thaw_product', { p_product: p.id, p_days: 2 })
    if (error) { toast(niceError(error)); return }
    undoToast(data as string, 'Fuori dal freezer: ora è in frigo, consumalo entro 2 giorni 🧊')
  }

  return (
    <section>
      <div className={'hero-talk mood-' + mood}>
        <Mascot mood={mood} size={96} className={mood === 'panico' ? 'shake' : 'bob'} />
        <div className="bubble">
          {items === null ? 'Apro gli sportelli…' : line}
          {!!items?.length && <button className="bubble-action" onClick={() => setRecipes(true)}>🍳 Cosa cucino?</button>}
        </div>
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
                  <span className="qty-pill">×{fmtQty(Number(p.quantity))}{p.frozen_on ? ' · ❄️ congelato' : ''}</span>
                </span>
                <Stub date={p.expires_on} estimated={p.expiry_source === 'stimata'} />
              </button>
              <div className="product-actions">
                <button className="round" title="Usato in parte" aria-label="Usato in parte" onClick={() => setUsing(p)}><IconMinus size={18} /></button>
                <button className="round ok" title="Finito" aria-label="Finito tutto" onClick={() => useAll(p, 'consumato')}><IconCheck size={18} /></button>
                <button className="round bad" title="Buttato" aria-label="Buttato tutto" onClick={() => useAll(p, 'buttato')}><IconTrash size={18} /></button>
                {p.location === 'freezer'
                  ? <button className="round ice" title="Togli dal freezer" aria-label="Togli dal freezer" onClick={() => thaw(p)}><IconThaw size={18} /></button>
                  : <button className="round ice" title="Metti in freezer" aria-label="Metti in freezer" onClick={() => setFreezing(p)}><IconSnow size={18} /></button>}
              </div>
            </li>
          )
        })}
      </ul>

      <button className="fab" onClick={() => setEditing('nuovo')} aria-label="Aggiungi prodotto"><IconPlus size={28} /></button>
      {using && <UseSheet product={using} onClose={() => setUsing(null)} onOpened={p => setOpened(p)} />}
      {opened && <OpenedSheet product={opened} onClose={() => setOpened(null)} />}
      {recipes && <RecipesSheet hub={hub} onClose={() => setRecipes(false)} />}
      {freezing && <FreezeSheet product={freezing} onClose={() => setFreezing(null)} />}
      {editing && <ProductSheet hub={hub} product={editing === 'nuovo' ? null : editing}
        defaultLocation={filter === 'tutto' ? undefined : filter} onClose={() => setEditing(null)} />}
    </section>
  )
}
