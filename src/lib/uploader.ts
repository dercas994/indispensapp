import { supabase } from './supabase'
import { prepare } from './image'

/*
 * Coda di caricamento delle foto: scatti e vai avanti, le foto salgono in background.
 * Ogni foto: versione grande in "scansioni" (verrà cancellata dopo la lettura)
 * e miniatura in "miniature" (resta solo se il prodotto viene tenuto).
 */
export interface QueueState { pending: number; done: number; failed: number }
export interface PhotoTag { item_no: number; role: 'fronte' | 'data' | 'extra' }
type Job = { sessionId: string; hubId: string; src: Blob | HTMLCanvasElement; receipt: boolean; tag?: PhotoTag }

const states = new Map<string, QueueState>()
const listeners = new Set<() => void>()
const jobs: Job[] = []
let running = false

const notify = () => listeners.forEach(l => l())
export function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } }
export function queueState(sessionId: string): QueueState { return states.get(sessionId) ?? { pending: 0, done: 0, failed: 0 } }
const bump = (id: string, k: keyof QueueState, n: number) => {
  const s = { ...queueState(id) }; s[k] += n; states.set(id, s); notify()
}

export function enqueue(sessionId: string, hubId: string, src: Blob | HTMLCanvasElement, receipt = false, tag?: PhotoTag) {
  jobs.push({ sessionId, hubId, src, receipt, tag }); bump(sessionId, 'pending', 1)
  if (!running) run()
}

async function uploadOne(j: Job) {
  const { full, thumb } = await prepare(j.src, j.receipt || j.tag?.role === 'data' ? 2200 : 1600)
  const id = crypto.randomUUID()
  const path = `${j.hubId}/${j.sessionId}/${id}.jpg`
  for (let attempt = 0; ; attempt++) {
    try {
      const a = await supabase.storage.from('scansioni').upload(path, full, { contentType: 'image/jpeg', upsert: true })
      if (a.error) throw a.error
      const b = j.receipt ? { error: true } : await supabase.storage.from('miniature').upload(path, thumb, { contentType: 'image/jpeg', upsert: true })
      const { error } = await supabase.from('session_photos').insert({ id, session_id: j.sessionId, path, thumb_path: b.error ? null : path, is_receipt: j.receipt, item_no: j.tag?.item_no ?? null, role: j.tag?.role ?? null })
      if (error) throw error
      return
    } catch (e) {
      if (attempt >= 4) throw e
      await new Promise(r => setTimeout(r, 1500 * (attempt + 1)))
    }
  }
}

async function run() {
  running = true
  while (jobs.length) {
    const j = jobs.shift()!
    try { await uploadOne(j); bump(j.sessionId, 'done', 1) } catch (e) { console.warn('upload', e); bump(j.sessionId, 'failed', 1) }
    bump(j.sessionId, 'pending', -1)
  }
  running = false
}

/** Aspetta che le foto di una sessione siano tutte caricate. */
export function waitFor(sessionId: string): Promise<QueueState> {
  return new Promise(res => {
    const check = () => { const s = queueState(sessionId); if (s.pending === 0) { off(); res(s) } }
    const off = subscribe(check); check()
  })
}

// avviso se si prova a chiudere la pagina con foto ancora da caricare
addEventListener('beforeunload', e => { if (jobs.length || running) { e.preventDefault() } })
