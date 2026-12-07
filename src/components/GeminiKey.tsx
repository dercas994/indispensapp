import { useEffect, useState, type FormEvent } from 'react'
import { supabase, niceError } from '../lib/supabase'
import { toast } from './Toast'

const STEPS = [
  <>Apri <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio → API key</a> e accedi con un account Google (serve essere maggiorenni).</>,
  <>Premi <b>Crea chiave API</b> (“Create API key”). Se ti chiede un progetto, vai pure col primo proposto.</>,
  <>Copia la chiave: è una lunga stringa che inizia con <code>AIza</code> oppure <code>AQ.</code></>,
  <>Incollala qui sotto e premi <b>Collega</b>. Fatto: vale su tutti i tuoi dispositivi.</>,
]

export default function GeminiKey() {
  const [hint, setHint] = useState<string | null | undefined>(undefined)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [tutorial, setTutorial] = useState(false)

  useEffect(() => { supabase.rpc('gemini_key_hint').then(({ data }) => setHint((data as string | null) ?? null)) }, [])

  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true)
    const { data, error } = await supabase.rpc('set_gemini_key', { p_key: key })
    setBusy(false)
    if (error) { toast(niceError(error)); return }
    setHint(data as string); setKey(''); setTutorial(false)
    toast('Chiave collegata! Il barattolo ora sa leggere 🤓')
  }
  async function remove() {
    if (!confirm('Scollegare la chiave Gemini? Potrai sempre inserirne una nuova.')) return
    const { error } = await supabase.rpc('delete_gemini_key')
    if (error) toast(niceError(error)); else { setHint(null); toast('Chiave cancellata') }
  }

  return (
    <div className="card">
      <h3>🤖 La tua chiave Gemini</h3>
      {hint === undefined && <p className="muted">Controllo…</p>}
      {hint && (
        <>
          <p>✅ Collegata (<b>{hint}</b>). È salvata cifrata: nemmeno l’app può rileggerla.</p>
          <div className="row-actions">
            <button className="btn small" onClick={() => setTutorial(true)}>Sostituisci</button>
            <button className="btn small danger ghost" onClick={remove}>Cancella</button>
          </div>
        </>
      )}
      {hint === null && !tutorial && (
        <>
          <p>Per leggere le foto della spesa ognuno usa la <b>propria</b> chiave Gemini, gratuita. Ci vogliono due minuti.</p>
          <button className="btn primary" onClick={() => setTutorial(true)}>Collegala ora</button>
        </>
      )}
      {tutorial && (
        <>
          <ol className="steps">{STEPS.map((s, i) => <li key={i}>{s}</li>)}</ol>
          <form className="form" onSubmit={save}>
            <label>Chiave API<input value={key} onChange={e => setKey(e.target.value)} placeholder="AIza… oppure AQ.…" autoComplete="off" autoCapitalize="off" spellCheck={false} required /></label>
            <div className="row-actions">
              <button className="btn primary" disabled={busy}>{busy ? 'Collego…' : 'Collega'}</button>
              <button type="button" className="btn ghost" onClick={() => setTutorial(false)}>Annulla</button>
            </div>
          </form>
          <p className="fineprint">Le foto passano da Google solo per essere lette e vengono cancellate subito dopo. Nello Spazio economico europeo Google non le usa per addestrare i suoi modelli.</p>
        </>
      )}
    </div>
  )
}
