import { useMemo, useState } from 'react'
import { supabase, niceError } from '../lib/supabase'
import { useProducts } from '../lib/useProducts'
import { LOCATIONS, type Hub, type Location, type Product } from '../lib/types'
import { categoryOf } from '../lib/categories'
import { expiryLabel, urgency } from '../lib/dates'
import { consumed, emptyPantry, thrown, urgentBanner } from '../lib/jokes'
import ProductSheet from './ProductSheet'
import { useThumbs } from '../lib/thumbs'
import { toast } from './Toast'

type Filter = 'tutto' | Location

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
      {items && items.length > 0 && (
        <div className={'banner ' + (urgent.expired ? 'bad' : urgent.soon ? 'warn' : 'ok')}>
          {urgentBanner(urgent.expired, urgent.soon)}
        </div>
      )}

      <div className="chips">
        <button className={filter === 'tutto' ? 'on' : ''} onClick={() => setFilter('tutto')}>Tutto <small>{counts.tutto}</small></button>
        {LOCATIONS.map(l => (
          <button key={l.id} className={filter === l.id ? 'on' : ''} onClick={() => setFilter(l.id)}>{l.emoji} {l.label} <small>{counts[l.id]}</small></button>
        ))}
      </div>
      {(items?.length ?? 0) > 6 && <input className="search" type="search" placeholder="Cerca… (tipo «dov’è finito il pesto?»)" value={query} onChange={e => setQuery(e.target.value)} />}

      {error && <p className="error">{error}</p>}
      {items === null && <p className="muted center">Apro gli sportelli…</p>}
      {items && items.length === 0 && (
        <div className="empty"><div className="big">🫙</div><p>{emptyPantry()}</p>
          <button className="btn primary" onClick={() => setEditing('nuovo')}>Aggiungi il primo prodotto</button></div>
      )}

      <ul className="products">
        {shown.map(p => {
          const u = urgency(p.expires_on)
          const cat = categoryOf(p.category)
          return (
            <li key={p.id} className={'product u-' + u}>
              <button className="product-main" onClick={() => setEditing(p)}>
                {thumb(p.thumb_path) ? <img className="thumb" src={thumb(p.thumb_path)} alt="" /> : <span className="product-emoji">{cat.emoji}</span>}
                <span className="product-text">
                  <b>{p.name}</b>
                  <small>{[p.brand, p.size, LOCATIONS.find(l => l.id === p.location)?.emoji].filter(Boolean).join(' · ')}</small>
                </span>
                <span className="product-exp">
                  <span className="badge">{expiryLabel(p.expires_on)}</span>
                  {p.expiry_source === 'stimata' && <small title="Data stimata">≈ stimata</small>}
                </span>
              </button>
              <div className="product-actions">
                <span className="qty">×{Number(p.quantity)}</span>
                <button title="Ne ho usato uno" onClick={() => minusOne(p)}>−1</button>
                <button title="Finito" onClick={() => close(p, 'consumato')}>😋</button>
                <button title="Buttato" onClick={() => close(p, 'buttato')}>🗑️</button>
              </div>
            </li>
          )
        })}
      </ul>

      <button className="fab" onClick={() => setEditing('nuovo')} aria-label="Aggiungi prodotto">＋</button>
      {editing && <ProductSheet hub={hub} product={editing === 'nuovo' ? null : editing}
        defaultLocation={filter === 'tutto' ? undefined : filter} onClose={() => setEditing(null)} />}
    </section>
  )
}
