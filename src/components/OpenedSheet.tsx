import { useEffect, useState } from 'react'
import { supabase, niceError } from '../lib/supabase'
import type { Product } from '../lib/types'
import { addDays, formatDate, todayISO } from '../lib/dates'
import Sheet from './Sheet'
import Mascot from './Mascot'
import { toast } from './Toast'

/** Dopo la prima apertura: "ora che è aperto dura N giorni, aggiorno la scadenza?" */
export default function OpenedSheet({ product, onClose }: { product: Product; onClose: () => void }) {
  const [info, setInfo] = useState<{ days: number; tip: string; fridge?: boolean } | null>(null)

  useEffect(() => {
    supabase.functions.invoke('consigli', { body: { action: 'aperto', product_id: product.id } }).then(({ data, error }) => {
      if (error || !data?.days) { onClose(); return }
      const until = addDays(todayISO(), data.days)
      // se la scadenza attuale arriva prima, non c'è niente da cambiare
      if (product.expires_on && product.expires_on <= until && !(data.fridge && product.location === 'dispensa')) { onClose(); return }
      setInfo(data)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id])

  if (!info) return null
  const until = addDays(todayISO(), info.days)
  const earlier = !product.expires_on || until < product.expires_on
  const toFridge = !!info.fridge && product.location === 'dispensa'

  async function apply() {
    const patch: Record<string, unknown> = {}
    if (earlier) { patch.expires_on = until; patch.expiry_source = 'stimata' }
    if (toFridge) patch.location = 'frigo'
    const { error } = await supabase.from('products').update(patch).eq('id', product.id)
    toast(error ? niceError(error) : 'Fatto! Scadenza da aperto aggiornata 👍')
    onClose()
  }

  return (
    <Sheet title="Appena aperto" onClose={onClose}>
      <div className="form">
        <div className="working">
          <Mascot mood="preoccupato" size={64} />
          <p>Ora che <b>{product.name}</b> è aperto dura circa <b>{info.days} {info.days === 1 ? 'giorno' : 'giorni'}</b>
            {earlier ? <>: lo consumerei entro <b>{formatDate(until, { weekday: 'short', day: 'numeric', month: 'short' })}</b>.</> : '.'}
            {toFridge && <> E da aperto va <b>in frigo</b>.</>}</p>
        </div>
        {info.tip && <div className="tip">💡 {info.tip}</div>}
        <div className="row-actions">
          <button className="btn primary" onClick={apply}>{toFridge && earlier ? 'Aggiorna e sposta in frigo' : toFridge ? 'Sposta in frigo' : 'Aggiorna la scadenza'}</button>
          <button className="btn ghost" onClick={onClose}>Lascia com’è</button>
        </div>
      </div>
    </Sheet>
  )
}
