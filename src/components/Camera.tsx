import { useEffect, useRef, useState } from 'react'
import { enqueue, queueState, subscribe } from '../lib/uploader'

/**
 * Fotocamera a raffica: scatti, la foto parte in background, scatti ancora.
 * Se la fotocamera live non è disponibile si usa quella del telefono o la galleria.
 */
export default function Camera({ sessionId, hubId, kind, onClose }:
  { sessionId: string; hubId: string; kind: 'singoli' | 'cumulativa'; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState('')
  const [shots, setShots] = useState(0)
  const [flash, setFlash] = useState(false)
  const [last, setLast] = useState<string | null>(null)
  const [q, setQ] = useState(queueState(sessionId))
  const [receipt, setReceipt] = useState(false)
  const [receipts, setReceipts] = useState(0)

  useEffect(() => subscribe(() => setQ(queueState(sessionId))), [sessionId])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no-media')
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        })
        if (cancelled) { s.getTracks().forEach(t => t.stop()); return }
        stream.current = s
        if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}) }
        setReady(true)
      } catch (e) {
        const name = (e as { name?: string })?.name
        setFailed(name === 'NotAllowedError'
          ? 'Mi hai negato la fotocamera 🙈 Puoi riattivarla dalle impostazioni del browser, oppure usare i bottoni qui sotto.'
          : 'Non riesco ad aprire la fotocamera qui. Usa i bottoni qui sotto: funzionano lo stesso.')
      }
    })()
    document.body.classList.add('noscroll')
    return () => {
      cancelled = true
      stream.current?.getTracks().forEach(t => t.stop())
      document.body.classList.remove('noscroll')
      if (last) URL.revokeObjectURL(last)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function shoot() {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    enqueue(sessionId, hubId, c, receipt)
    if (receipt) setReceipts(n => n + 1); else setShots(n => n + 1)
    setFlash(true); setTimeout(() => setFlash(false), 120)
    try { navigator.vibrate?.(25) } catch { /* niente */ }
    c.toBlob(b => { if (b) setLast(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(b) }) }, 'image/jpeg', 0.5)
  }

  function addFiles(files: FileList | null) {
    if (!files) return
    for (const f of Array.from(files)) if (f.type.startsWith('image/')) {
      enqueue(sessionId, hubId, f, receipt)
      if (receipt) setReceipts(n => n + 1); else setShots(n => n + 1)
    }
  }

  const hint = receipt ? 'Scontrino: inquadralo tutto, dritto e ben illuminato. Anche in più foto.' : kind === 'cumulativa'
    ? 'Metti la spesa sul tavolo, etichette verso l’alto, e scatta dall’alto.'
    : 'Prodotto per prodotto: prima il fronte, poi la data di scadenza.'

  return (
    <div className="camera">
      <div className="camera-top">
        <button className="cam-btn" onClick={onClose}>✕</button>
        <div className="cam-count">
          <b>{shots} foto{receipts ? ` + ${receipts} scontrin${receipts === 1 ? 'o' : 'i'}` : ''}</b>
          <small>{q.pending > 0 ? `☁️ ${q.pending} in caricamento` : q.done > 0 ? '☁️ tutto caricato' : ''}{q.failed ? ` · ⚠️ ${q.failed} non riuscite` : ''}</small>
        </div>
        <button className="cam-btn done" onClick={onClose}>Fine</button>
      </div>

      <div className={'camera-view' + (receipt ? ' receipt-mode' : '')}>
        <video ref={video} playsInline muted autoPlay />
        {!ready && !failed && <p className="cam-msg">Apro la fotocamera…</p>}
        {failed && <p className="cam-msg">{failed}</p>}
        {flash && <div className="cam-flash" />}
        <p className="cam-hint">{hint}</p>
      </div>

      <div className="camera-bottom">
        <label className="cam-side">
          {last ? <img src={last} alt="Ultima foto" /> : <span>🖼️</span>}
          <input type="file" accept="image/*" multiple onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
          <small>Galleria</small>
        </label>
        {ready ? (
          <button className="shutter" onClick={shoot} aria-label="Scatta" />
        ) : (
          <label className="shutter alt" aria-label="Scatta con la fotocamera del telefono">
            📷<input type="file" accept="image/*" capture="environment" onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
          </label>
        )}
        <button className={'cam-side receipt' + (receipt ? ' on' : '')} onClick={() => setReceipt(r => !r)} aria-pressed={receipt}>
          <span>🧾</span>
          <small>{receipt ? 'Scontrino ✓' : 'Scontrino'}</small>
        </button>
      </div>
    </div>
  )
}
