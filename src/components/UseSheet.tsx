import { useState } from 'react'
import { supabase, niceError } from '../lib/supabase'
import type { Product } from '../lib/types'
import { fmtQty } from '../lib/qty'
import Sheet from './Sheet'
import { toast } from './Toast'
import { addToList, undoToast } from './actions'

/** "Quanto ne hai usato?": mangiato o buttato, tutto o in parte. */
export default function UseSheet({ product, initialKind = 'consumato', onClose, onOpened }:
  { product: Product; initialKind?: 'consumato' | 'buttato'; onClose: () => void; onOpened?: (p: Product) => void }) {
  const [kind, setKind] = useState<'consumato' | 'buttato'>(initialKind)
  const [busy, setBusy] = useState(false)
  const q = Number(product.quantity)
  const amounts = [0.25, 0.5, 0.75, ...Array.from({ length: Math.min(Math.floor(q), 6) }, (_, i) => i + 1)].filter(a => a < q - 0.001)

  async function go(amount: number | null) {
    setBusy(true)
    const { data, error } = await supabase.rpc('use_product', { p_product: product.id, p_kind: kind, p_amount: amount })
    setBusy(false)
    if (error) { toast(niceError(error)); return }
    const all = amount === null || amount >= q - 0.001
    undoToast(data as string, kind === 'consumato'
      ? (all ? 'Finito! Spreco evitato 🎉' : `Segnato: ne hai usato ${fmtQty(amount!)} 🍽️`)
      : (all ? 'Buttato. Lo segno nelle statistiche 🫣' : `Buttato ${fmtQty(amount!)}. Capita 🤷`),
      all ? { label: 'Ricompra', run: () => addToList(product.hub_id, product.name, product.category) } : undefined)
    onClose()
    // appena aperto: la scadenza di solito si accorcia
    if (!all && !product.opened_on && product.location !== 'freezer') onOpened?.(product)
  }

  return (
    <Sheet title={product.name} onClose={onClose}>
      <div className="form">
        <div className="seg">
          <button className={kind === 'consumato' ? 'on' : ''} onClick={() => setKind('consumato')}>😋 Mangiato</button>
          <button className={kind === 'buttato' ? 'on' : ''} onClick={() => setKind('buttato')}>🗑️ Buttato</button>
        </div>
        <p className="muted">Ce n’è ancora <b>{fmtQty(q)}</b> {q === 1 ? 'confezione' : 'confezioni'}. Quanto {kind === 'consumato' ? 'ne hai usato' : 'ne hai buttato'}?</p>
        <div className="amounts">
          {amounts.map(a => (
            <button key={a} className="amount" disabled={busy} onClick={() => go(a)}>
              <b>{fmtQty(a)}</b><small>{a < 1 ? 'di una' : a === 1 ? 'confezione' : 'confezioni'}</small>
            </button>
          ))}
          <button className={'amount all ' + kind} disabled={busy} onClick={() => go(null)}>
            <b>Tutto</b><small>{kind === 'consumato' ? 'finito!' : 'via tutto'}</small>
          </button>
        </div>
      </div>
    </Sheet>
  )
}
