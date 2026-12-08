import { useEffect, useState } from 'react'

type Extra = { label: string; run: () => void }
type T = { id: number; text: string; undo?: () => void; extra?: Extra }
let push: ((t: T) => void) | null = null
let n = 0

/** Messaggio veloce in basso, con "Annulla" e un'azione in più opzionali. */
export function toast(text: string, undo?: () => void, extra?: Extra) { push?.({ id: ++n, text, undo, extra }) }

export function Toaster() {
  const [list, setList] = useState<T[]>([])
  useEffect(() => {
    push = t => { setList(l => [...l.slice(-2), t]); setTimeout(() => setList(l => l.filter(x => x.id !== t.id)), t.extra ? 7000 : 4500) }
    return () => { push = null }
  }, [])
  const close = (id: number) => setList(l => l.filter(x => x.id !== id))
  return (
    <div className="toasts">
      {list.map(t => (
        <div key={t.id} className="toast">
          <span>{t.text}</span>
          {t.extra && <button onClick={() => { t.extra!.run(); close(t.id) }}>{t.extra.label}</button>}
          {t.undo && <button onClick={() => { t.undo!(); close(t.id) }}>Annulla</button>}
        </div>
      ))}
    </div>
  )
}
