import { useState, type FormEvent } from 'react'
import { supabase, niceError } from '../lib/supabase'
import Mascot from './Mascot'

export const HUB_EMOJI = ['🏠', '🏡', '🏰', '🛖', '🏢', '⛺', '🚐', '🍝']

export default function HubSetup({ onDone, compact = false }: { onDone: () => void; compact?: boolean }) {
  const [name, setName] = useState('Casa')
  const [emoji, setEmoji] = useState('🏠')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function create(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.rpc('create_hub', { p_name: name.trim(), p_emoji: emoji })
    setBusy(false)
    if (error) setError(niceError(error)); else onDone()
  }
  async function join(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.rpc('join_hub', { p_code: code })
    setBusy(false)
    if (error) setError(niceError(error)); else onDone()
  }

  return (
    <div className={compact ? '' : 'auth'}>
      {!compact && <>
        <Mascot mood="festa" size={120} className="bob" />
        <h2 className="brand">Benvenuto, sbadato!</h2>
        <p className="tagline">Prima di tutto ti serve un <b>hub</b>: la dispensa di casa, da condividere con chi vive con te.</p>
      </>}

      <form className="card form" onSubmit={create}>
        <h3>Crea un hub</h3>
        <label>Nome<input value={name} onChange={e => setName(e.target.value)} maxLength={40} required /></label>
        <div className="emoji-row">
          {HUB_EMOJI.map(x => <button type="button" key={x} className={x === emoji ? 'on' : ''} onClick={() => setEmoji(x)}>{x}</button>)}
        </div>
        <button className="btn primary" disabled={busy}>Crea l’hub</button>
      </form>

      <form className="card form" onSubmit={join}>
        <h3>Entra in un hub esistente</h3>
        <p className="muted">Chiedi il codice a chi l’ha creato: lo trova in “Altro”.</p>
        <label>Codice hub<input value={code} onChange={e => setCode(e.target.value)} placeholder="K7PX2M" autoCapitalize="characters" required /></label>
        <button className="btn" disabled={busy}>Entra</button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  )
}
