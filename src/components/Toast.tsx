import { useEffect, useState } from 'react'

type T = { id: number; text: string; undo?: () => void }
let push: ((t: T) => void) | null = null
let n = 0

/** Messaggio veloce in basso, con "Annulla" opzionale. */
export function toast(text: string, undo?: () => void) { push?.({ id: ++n, text, undo }) }

export function Toaster() {
  const [list, setList] = useState<T[]>([])
  useEffect(() => {
    push = t => { setList(l => [...l.slice(-2), t]); setTimeout(() => setList(l => l.filter(x => x.id !== t.id)), 4500) }
    return () => { push = null }
  }, [])
  return (
    <div className="toasts">
      {list.map(t => (
        <div key={t.id} className="toast">
          <span>{t.text}</span>
          {t.undo && <button onClick={() => { t.undo!(); setList(l => l.filter(x => x.id !== t.id)) }}>Annulla</button>}
        </div>
      ))}
    </div>
  )
}
