import { useEffect, useState } from 'react'
import { supabase, niceError } from '../lib/supabase'
import { LOCATIONS, type Hub, type Location } from '../lib/types'
import { CATEGORIES, categoryOf } from '../lib/categories'
import { expiryLabel, urgency } from '../lib/dates'
import { useThumbs } from '../lib/thumbs'
import type { ShopSession } from './Shopping'
import { toast } from './Toast'
import Mascot from './Mascot'
import { SOURCE_LABEL, eur } from '../lib/prices'

interface Item {
  id: string; name: string; brand: string; size: string; category: string; quantity: number; location: Location
  expires_on: string | null; expiry_source: 'letta' | 'stimata' | 'manuale' | null; confidence: 'alta' | 'media' | 'bassa'
  ai_note: string; thumb_path: string | null; discarded: boolean; price: number | null; price_source: string | null
}

const CONF = { alta: 'letto bene', media: 'da controllare', bassa: 'incerto, controlla' }

/** Revisione della spesa letta dal cloud: correggi con un tap e metti via tutto. */
export default function Review({ session, hub, onClose }: { session: ShopSession; hub: Hub; onClose: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const thumb = useThumbs((items ?? []).map(i => i.thumb_path))

  useEffect(() => {
    supabase.from('session_items').select('*').eq('session_id', session.id).order('created_at')
      .then(({ data }) => setItems(((data ?? []) as Item[]).sort((a, b) => order(a) - order(b))))
  }, [session.id])

  async function patch(id: string, p: Partial<Item>) {
    setItems(list => list?.map(i => (i.id === id ? { ...i, ...p } : i)) ?? null)
    const { error } = await supabase.from('session_items').update(p).eq('id', id)
    if (error) toast(niceError(error))
  }

  async function confirmAll() {
    setBusy(true)
    const { data, error } = await supabase.rpc('confirm_session', { p_session: session.id })
    setBusy(false)
    if (error) { toast(niceError(error)); return }
    toast(`${data} prodotti messi via! La dispensa ti ringrazia 🫙✨`)
    onClose()
  }

  const kept = (items ?? []).filter(i => !i.discarded)
  const toCheck = kept.filter(i => i.confidence !== 'alta').length

  return (
    <section className="review">
      <div className="review-head">
        <button className="btn small ghost" onClick={onClose}>‹ Indietro</button>
        <div>
          <h2>Controlla la spesa</h2>
          <p className="muted">{kept.length} prodotti{toCheck ? ` · ${toCheck} da controllare` : ' · tutto chiaro'}</p>
        </div>
      </div>

      {session.status === 'in_pausa' && <p className="banner warn">Alcune foto devono ancora essere lette: se metti via adesso, quelle restanti verranno scartate.</p>}
      {items === null && <p className="muted center">Carico la lista…</p>}
      {items?.length === 0 && <div className="empty"><Mascot mood="sbadato" size={100} /><p>{session.error ?? 'Non ho trovato prodotti.'}</p></div>}

      <ul className="review-list">
        {(items ?? []).map(i => {
          const cat = categoryOf(i.category)
          const isOpen = open === i.id
          return (
            <li key={i.id} className={`review-item conf-${i.confidence}${i.discarded ? ' discarded' : ''} u-${urgency(i.expires_on)}`}>
              <button className="review-main" onClick={() => setOpen(isOpen ? null : i.id)}>
                {thumb(i.thumb_path) ? <img className="thumb" src={thumb(i.thumb_path)} alt="" /> : <span className="thumb emoji">{cat.emoji}</span>}
                <span className="product-text">
                  <b>{i.name || 'Prodotto misterioso'}</b>
                  <small>{[i.brand, i.size].filter(Boolean).join(', ') || categoryOf(i.category).label} — {LOCATIONS.find(l => l.id === i.location)?.label.toLowerCase()}, ×{Number(i.quantity)}</small>
                  <small className="conf"><i />{CONF[i.confidence]}{i.ai_note ? `: ${i.ai_note}` : ''}</small>
                </span>
                <span className="product-exp">
                  <span className="badge">{expiryLabel(i.expires_on)}</span>
                  {i.expiry_source === 'stimata' && <small>≈ stimata</small>}
                  {i.price != null && <small>{i.price_source === 'comunita' ? '≈ ' : ''}{eur(i.price)}</small>}
                </span>
              </button>

              {isOpen && !i.discarded && (
                <div className="review-edit form">
                  <label>Nome<input defaultValue={i.name} maxLength={80} onBlur={e => e.target.value.trim() !== i.name && patch(i.id, { name: e.target.value.trim() })} /></label>
                  <div className="row">
                    <label>Marca<input defaultValue={i.brand} maxLength={60} onBlur={e => e.target.value.trim() !== i.brand && patch(i.id, { brand: e.target.value.trim() })} /></label>
                    <label>Formato<input defaultValue={i.size} maxLength={30} onBlur={e => e.target.value.trim() !== i.size && patch(i.id, { size: e.target.value.trim() })} /></label>
                  </div>
                  <div className="seg">
                    {LOCATIONS.map(l => <button type="button" key={l.id} className={i.location === l.id ? 'on' : ''} onClick={() => patch(i.id, { location: l.id })}>{l.emoji} {l.label}</button>)}
                  </div>
                  <div className="row">
                    <label>Quantità
                      <span className="stepper">
                        <button type="button" onClick={() => patch(i.id, { quantity: Math.max(1, Number(i.quantity) - 1) })}>−</button>
                        <b>{Number(i.quantity)}</b>
                        <button type="button" onClick={() => patch(i.id, { quantity: Number(i.quantity) + 1 })}>＋</button>
                      </span>
                    </label>
                    <label>Scadenza<input type="date" value={i.expires_on ?? ''} onChange={e => patch(i.id, { expires_on: e.target.value || null, expiry_source: e.target.value ? 'manuale' : null, confidence: 'alta' })} /></label>
                  </div>
                  <label>Prezzo di una confezione (€)
                    <input inputMode="decimal" defaultValue={i.price != null ? String(i.price).replace('.', ',') : ''} placeholder="dallo scontrino, se c’era"
                      onBlur={e => { const v = e.target.value.trim(); const n = v ? Math.max(0, Number(v.replace(',', '.')) || 0) : null; if (n !== i.price) patch(i.id, { price: n, price_source: n == null ? null : 'manuale' }) }} />
                  </label>
                  {i.price != null && i.price_source && <p className="muted price-hint">Prezzo {SOURCE_LABEL[i.price_source] ?? ''}. Vale solo per {[i.name, i.brand, i.size].filter(Boolean).join(', ')}.</p>}
                  <label>Categoria
                    <select value={i.category} onChange={e => patch(i.id, { category: e.target.value })}>
                      {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.emoji} {c.label}</option>)}
                    </select>
                  </label>
                  <div className="row-actions">
                    {i.confidence !== 'alta' && <button type="button" className="btn small" onClick={() => { patch(i.id, { confidence: 'alta' }); setOpen(null) }}>👍 Va bene così</button>}
                    <button type="button" className="btn small ghost danger" onClick={() => { patch(i.id, { discarded: true }); setOpen(null) }}>🗑️ Scarta</button>
                  </div>
                </div>
              )}
              {i.discarded && <button className="link" onClick={() => patch(i.id, { discarded: false })}>Scartato — ripristina</button>}
            </li>
          )
        })}
      </ul>

      {kept.length > 0 && (
        <div className="review-bar">
          <button className="btn primary big-btn" disabled={busy} onClick={confirmAll}>{busy ? 'Metto via…' : `Metti via tutto (${kept.length})`}</button>
        </div>
      )}
      <p className="fineprint center">Le foto sono già state cancellate: restano solo le miniature dei prodotti che tieni.
        I prezzi letti dagli scontrini finiscono, anonimi, nella banca prezzi comune: solo prodotto, prezzo e giorno, mai chi li ha comprati.</p>
    </section>
  )
}

const order = (i: Item) => (i.confidence === 'bassa' ? 0 : i.confidence === 'media' ? 1 : 2)
