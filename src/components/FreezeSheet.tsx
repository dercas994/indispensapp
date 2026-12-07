import { useEffect, useState } from 'react'
import { supabase, niceError } from '../lib/supabase'
import type { Product } from '../lib/types'
import { addDays, formatDate, todayISO } from '../lib/dates'
import Sheet from './Sheet'
import Mascot from './Mascot'
import { toast } from './Toast'
import { undoToast } from './actions'

interface Advice { suitable: boolean; days: number; tip: string; source: 'ia' | 'tabella' }

/** Metti in freezer: il barattolo (Gemini) consiglia per quanto tenerlo e come. */
export default function FreezeSheet({ product, onClose }: { product: Product; onClose: () => void }) {
  const [advice, setAdvice] = useState<Advice | null>(null)
  const [until, setUntil] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase.functions.invoke('consigli', { body: { action: 'freezer', product_id: product.id } }).then(({ data, error }) => {
      const a: Advice = !error && data?.days ? data as Advice : { suitable: true, days: 90, tip: 'Mettilo in un sacchetto ben chiuso, togliendo l’aria.', source: 'tabella' }
      setAdvice(a)
      setUntil(addDays(todayISO(), a.days))
    })
  }, [product.id])

  async function freeze() {
    setBusy(true)
    const { data, error } = await supabase.rpc('freeze_product', { p_product: product.id, p_until: until, p_tip: advice?.tip ?? '' })
    setBusy(false)
    if (error) { toast(niceError(error)); return }
    undoToast(data as string, 'In freezer! ❄️ Scadenza allungata.')
    onClose()
  }

  const months = advice ? Math.round(advice.days / 30) : 0

  return (
    <Sheet title="Metti in freezer" onClose={onClose}>
      <div className="form">
        <div className="working">
          <Mascot mood={!advice ? 'felice' : advice.suitable ? 'festa' : 'preoccupato'} size={64} className={!advice ? 'bob' : ''} />
          <div>
            <b>{product.name}</b>
            {!advice && <p className="muted">Chiedo al barattolo per quanto si conserva…</p>}
            {advice && (
              <p>{advice.suitable
                ? <>In freezer dura circa <b>{advice.days < 60 ? `${advice.days} giorni` : `${months} ${months === 1 ? 'mese' : 'mesi'}`}</b>.</>
                : <>Hmm, questo <b>non è il massimo da congelare</b>.</>}</p>
            )}
          </div>
        </div>
        {advice?.tip && <div className="tip">💡 {advice.tip}</div>}
        {advice && (
          <>
            <label>Consumalo entro<input type="date" value={until} min={todayISO()} onChange={e => setUntil(e.target.value)} /></label>
            {until && <p className="muted">Ti avviso prima del {formatDate(until, { day: 'numeric', month: 'long', year: 'numeric' })}.{advice.source === 'tabella' ? ' (Stima generica: la chiave Gemini non ha risposto.)' : ''}</p>}
            <button className="btn primary" disabled={busy || !until} onClick={freeze}>❄️ Metti in freezer</button>
          </>
        )}
      </div>
    </Sheet>
  )
}
