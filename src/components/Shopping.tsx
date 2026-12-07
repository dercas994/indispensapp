import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Hub } from '../lib/types'

/** Sessione spesa: arriva nel prossimo blocco di lavoro. Per ora spiega cosa farà. */
export default function Shopping({ hub, onGoSettings }: { hub: Hub; onGoSettings: () => void }) {
  const [hint, setHint] = useState<string | null | undefined>(undefined)
  useEffect(() => { supabase.rpc('gemini_key_hint').then(({ data }) => setHint((data as string | null) ?? null)) }, [])

  return (
    <section>
      <div className="card hero">
        <div className="big">📸🛒</div>
        <h2>Sessione spesa</h2>
        <p>Torni dal supermercato, scatti a raffica (fronte e data di ogni prodotto), premi <b>Invia spesa</b> e vai a fare altro.
          Il barattolo legge le etichette nel cloud, ti manda una notifica e tu devi solo controllare la lista.</p>
        <button className="btn primary" disabled>In arrivo nel prossimo aggiornamento 🚧</button>
      </div>
      <div className="card">
        <h3>Prima di cominciare</h3>
        {hint === undefined ? <p className="muted">Controllo…</p> : hint ? (
          <p>✅ La tua chiave Gemini è collegata ({hint}). Sei pronto per quando arriva la scansione.</p>
        ) : (
          <>
            <p>Per leggere le foto serve la <b>tua</b> chiave Gemini (gratuita). Si collega una volta sola e vale su tutti i tuoi dispositivi.</p>
            <button className="btn" onClick={onGoSettings}>Collega la chiave Gemini</button>
          </>
        )}
        <p className="muted">Hub: {hub.emoji} {hub.name}</p>
      </div>
    </section>
  )
}
