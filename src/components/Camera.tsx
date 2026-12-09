import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { enqueue, queueState, subscribe, type PhotoTag } from '../lib/uploader'

/*
 * Fotocamera a raffica.
 * Modalità "prodotto per prodotto": scatto guidato fronte → data, confezione dopo confezione.
 * Ogni foto viene etichettata con il numero della confezione, così due prodotti uguali
 * restano due confezioni (quantità 2) e non vengono scambiati per lo stesso.
 */
type Step = 'fronte' | 'data'
const guide = new Map<string, { item: number; step: Step }>() // resta se chiudi e riapri la fotocamera

export default function Camera({ sessionId, hubId, kind, onClose }:
  { sessionId: string; hubId: string; kind: 'singoli' | 'cumulativa'; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState('')
  const [flash, setFlash] = useState(false)
  const [last, setLast] = useState<string | null>(null)
  const [q, setQ] = useState(queueState(sessionId))
  const [receipt, setReceipt] = useState(false)
  const [receipts, setReceipts] = useState(0)
  const [shots, setShots] = useState(0)
  const [torch, setTorch] = useState<boolean | null>(null) // null = non disponibile
  const guided = kind === 'singoli'
  const [pos, setPos] = useState(() => guide.get(sessionId) ?? { item: 1, step: 'fronte' as Step })

  useEffect(() => subscribe(() => setQ(queueState(sessionId))), [sessionId])
  useEffect(() => { guide.set(sessionId, pos) }, [sessionId, pos])

  // riapro una sessione già iniziata: riparto dalla confezione successiva
  useEffect(() => {
    if (!guided || guide.has(sessionId)) return
    supabase.from('session_photos').select('item_no').eq('session_id', sessionId).not('item_no', 'is', null)
      .order('item_no', { ascending: false }).limit(1).then(({ data }) => {
        const max = data?.[0]?.item_no as number | undefined
        if (max) setPos({ item: max + 1, step: 'fronte' })
      })
  }, [guided, sessionId])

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
        const caps = (s.getVideoTracks()[0]?.getCapabilities?.() ?? {}) as { torch?: boolean }
        if (caps.torch) setTorch(false)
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
    }
  }, [])

  async function toggleTorch() {
    const track = stream.current?.getVideoTracks()[0]
    if (!track || torch === null) return
    try { await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch) } catch { setTorch(null) }
  }

  /** Etichetta della prossima foto e avanzamento della guida. */
  function nextTag(): PhotoTag | undefined {
    if (!guided || receipt) return undefined
    const tag: PhotoTag = { item_no: pos.item, role: pos.step }
    setPos(p => (p.step === 'fronte' ? { item: p.item, step: 'data' } : { item: p.item + 1, step: 'fronte' }))
    return tag
  }

  function send(src: Blob | HTMLCanvasElement, tag?: PhotoTag) {
    enqueue(sessionId, hubId, src, receipt, tag)
    if (receipt) setReceipts(n => n + 1); else setShots(n => n + 1)
  }

  function shoot(extra = false) {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    const tag = extra && guided && !receipt
      ? { item_no: pos.step === 'data' ? pos.item : Math.max(1, pos.item - 1), role: 'extra' as const }
      : nextTag()
    send(c, tag)
    setFlash(true); setTimeout(() => setFlash(false), 120)
    try { navigator.vibrate?.(25) } catch { /* niente */ }
    c.toBlob(b => { if (b) setLast(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(b) }) }, 'image/jpeg', 0.5)
  }

  function addFiles(files: FileList | null) {
    if (!files) return
    // dalla galleria non sappiamo cosa sia fronte e cosa data: le lascio abbinare a Gemini
    for (const f of Array.from(files)) if (f.type.startsWith('image/')) send(f, undefined)
  }

  const skipDate = () => setPos(p => ({ item: p.item + 1, step: 'fronte' }))

  const hint = receipt ? 'Scontrino: inquadralo tutto, dritto e ben illuminato. Anche in più foto.'
    : kind === 'cumulativa' ? 'Metti la spesa sul tavolo, etichette verso l’alto, e scatta dall’alto.'
    : pos.step === 'fronte' ? 'Inquadra il davanti della confezione.'
    : 'Ora la data (retro, tappo, fondo…). Se era già sul davanti, salta.'
  const done = guided ? pos.item - 1 : 0

  return (
    <div className="camera">
      <div className="camera-top">
        <button className="cam-btn" onClick={onClose}>✕</button>
        <div className="cam-count">
          <b>{guided ? `${done} ${done === 1 ? 'confezione' : 'confezioni'}` : `${shots} foto`}{receipts ? ` + ${receipts} scontrin${receipts === 1 ? 'o' : 'i'}` : ''}</b>
          <small>{q.pending > 0 ? `☁️ ${q.pending} in caricamento` : q.done > 0 ? '☁️ tutto caricato' : ''}{q.failed ? ` · ⚠️ ${q.failed} non riuscite` : ''}</small>
        </div>
        <button className="cam-btn done" onClick={onClose}>Fine</button>
      </div>

      {guided && !receipt && (
        <div className="guide">
          <span className={'guide-step' + (pos.step === 'fronte' ? ' on' : ' ok')}>1 · Fronte</span>
          <span className={'guide-step' + (pos.step === 'data' ? ' on' : '')}>2 · Data</span>
          <b>Confezione {pos.item}</b>
        </div>
      )}

      <div className={'camera-view' + (receipt ? ' receipt-mode' : '') + (guided && !receipt && pos.step === 'data' ? ' date-mode' : '')}>
        <video ref={video} playsInline muted autoPlay />
        {!ready && !failed && <p className="cam-msg">Apro la fotocamera…</p>}
        {failed && <p className="cam-msg">{failed}</p>}
        {guided && !receipt && pos.step === 'data' && ready && <div className="aim" />}
        {flash && <div className="cam-flash" />}
        {torch !== null && <button className={'torch' + (torch ? ' on' : '')} onClick={toggleTorch} aria-label="Torcia">🔦</button>}
        <p className="cam-hint">{hint}</p>
      </div>

      {guided && !receipt && (
        <div className="guide-actions">
          {pos.step === 'data' ? <button className="cam-btn skip" onClick={skipDate}>Data già nella foto o assente ⏭</button> : <span />}
          {(pos.step === 'data' || pos.item > 1) && ready ? <button className="cam-btn" onClick={() => shoot(true)}>＋ Altra foto di questa</button> : <span />}
        </div>
      )}

      <div className="camera-bottom">
        <label className="cam-side">
          {last ? <img src={last} alt="Ultima foto" /> : <span>🖼️</span>}
          <input type="file" accept="image/*" multiple onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
          <small>Galleria</small>
        </label>
        {ready ? (
          <button className={'shutter' + (guided && !receipt && pos.step === 'data' ? ' date' : '')} onClick={() => shoot()} aria-label="Scatta" />
        ) : (
          <label className="shutter alt" aria-label="Scatta con la fotocamera del telefono">
            📷<input type="file" accept="image/*" capture="environment" onChange={e => {
              const f = e.target.files?.[0]; if (f) send(f, nextTag()); e.target.value = ''
            }} />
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
