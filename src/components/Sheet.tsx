import { useEffect, type ReactNode } from 'react'

/** Pannello che sale dal basso. */
export default function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', k)
    document.body.classList.add('noscroll')
    return () => { removeEventListener('keydown', k); document.body.classList.remove('noscroll') }
  }, [onClose])
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="sheet-head"><h3>{title}</h3><button className="icon" onClick={onClose} aria-label="Chiudi">✕</button></div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  )
}
