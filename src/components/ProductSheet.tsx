import { useEffect, useState, type FormEvent } from 'react'
import { supabase, niceError } from '../lib/supabase'
import { LOCATIONS, type ExpirySource, type Hub, type Location, type Product } from '../lib/types'
import { CATEGORIES, categoryOf } from '../lib/categories'
import { addDays, todayISO } from '../lib/dates'
import Sheet from './Sheet'
import { toast } from './Toast'
import { communityPrice, eur } from '../lib/prices'

export default function ProductSheet({ hub, product, defaultLocation, onClose }:
  { hub: Hub; product: Product | null; defaultLocation?: Location; onClose: () => void }) {
  const [name, setName] = useState(product?.name ?? '')
  const [brand, setBrand] = useState(product?.brand ?? '')
  const [size, setSize] = useState(product?.size ?? '')
  const [category, setCategory] = useState(product?.category ?? 'altro')
  const [quantity, setQuantity] = useState(String(product?.quantity ?? 1))
  const [location, setLocation] = useState<Location>(product?.location ?? defaultLocation ?? 'dispensa')
  const [expires, setExpires] = useState(product?.expires_on ?? '')
  const [source, setSource] = useState<ExpirySource | null>(product?.expiry_source ?? null)
  const [notes, setNotes] = useState(product?.notes ?? '')
  const [price, setPrice] = useState(product?.price != null ? String(product.price).replace('.', ',') : '')
  const [touchedLocation, setTouchedLocation] = useState(!!product || !!defaultLocation)
  const [busy, setBusy] = useState(false)
  const [community, setCommunity] = useState<{ median: number; samples: number } | null>(null)
  useEffect(() => {
    const t = setTimeout(() => communityPrice(name, brand, size).then(setCommunity), 400)
    return () => clearTimeout(t)
  }, [name, brand, size])
  const [error, setError] = useState('')

  function pickCategory(id: string) {
    setCategory(id)
    if (!touchedLocation) setLocation(categoryOf(id).where)
  }
  function estimate() {
    setExpires(addDays(todayISO(), categoryOf(category).days)); setSource('stimata')
  }

  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const row = {
      hub_id: hub.id, name: name.trim(), brand: brand.trim(), size: size.trim(), category,
      quantity: Math.max(0, Number(quantity.replace(',', '.')) || 1), location,
      expires_on: expires || null, expiry_source: expires ? (source ?? 'manuale') : null, notes: notes.trim(),
      price: price.trim() ? Math.max(0, Number(price.replace(',', '.')) || 0) : null,
      price_source: !price.trim() ? null
        : product && product.price != null && Math.abs(product.price - (Number(price.replace(',', '.')) || 0)) < 0.001 ? (product.price_source ?? 'manuale') : 'manuale',
    }
    const { error } = product
      ? await supabase.from('products').update(row).eq('id', product.id)
      : await supabase.from('products').insert({ ...row, added_by: (await supabase.auth.getUser()).data.user?.id })
    setBusy(false)
    if (error) setError(niceError(error)); else { toast(product ? 'Salvato ✔️' : 'In dispensa! Ora non hai più scuse 😏'); onClose() }
  }

  async function remove() {
    if (!product || !confirm('Eliminare questo prodotto? (Non conta come buttato: sparisce e basta)')) return
    const { error } = await supabase.from('products').delete().eq('id', product.id)
    if (error) setError(niceError(error)); else onClose()
  }

  return (
    <Sheet title={product ? 'Modifica prodotto' : 'Nuovo prodotto'} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label>Cosa è?<input value={name} onChange={e => setName(e.target.value)} placeholder="Yogurt greco" maxLength={80} required autoFocus={!product} /></label>
        <div className="row">
          <label>Marca<input value={brand} onChange={e => setBrand(e.target.value)} maxLength={60} /></label>
          <label>Formato<input value={size} onChange={e => setSize(e.target.value)} placeholder="500 g" maxLength={30} /></label>
        </div>
        <label>Categoria
          <select value={category} onChange={e => pickCategory(e.target.value)}>
            {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.emoji} {c.label}</option>)}
          </select>
        </label>
        <div className="field-label">Dove lo metti?</div>
        <div className="seg">
          {LOCATIONS.map(l => <button type="button" key={l.id} className={location === l.id ? 'on' : ''}
            onClick={() => { setLocation(l.id); setTouchedLocation(true) }}>{l.emoji} {l.label}</button>)}
        </div>
        <div className="row">
          <label>Quantità<input inputMode="decimal" value={quantity} onChange={e => setQuantity(e.target.value)} /></label>
          <label>Scadenza<input type="date" value={expires} onChange={e => { setExpires(e.target.value); setSource('manuale') }} /></label>
        </div>
        <div className="row-actions">
          <button type="button" className="btn small" onClick={estimate}>🔮 Stima per me</button>
          {expires && <button type="button" className="btn small ghost" onClick={() => { setExpires(''); setSource(null) }}>Senza data</button>}
          {source === 'stimata' && expires && <span className="muted">Stima indicativa: controlla la confezione!</span>}
        </div>
        <label>Prezzo di una confezione (€)<input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} placeholder="facoltativo, serve per gli euro sprecati" /></label>
        {community && (
          <p className="muted price-hint">Nella comunità costa in media <b>{eur(community.median)}</b> ({community.samples} {community.samples === 1 ? 'segnalazione' : 'segnalazioni'}) per {[name, brand, size].filter(Boolean).join(', ')}.
            {!price && <> <button type="button" className="link" onClick={() => setPrice(String(community.median).replace('.', ','))}>Usa questo</button></>}</p>
        )}
        <label>Note<input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Aperto, metà, nascosto dietro al latte…" maxLength={200} /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Salvo…' : product ? 'Salva' : 'Metti via'}</button>
        {product && <button type="button" className="btn danger ghost" onClick={remove}>Elimina</button>}
      </form>
    </Sheet>
  )
}
