import { useState, type FormEvent } from 'react'
import { supabase, niceError } from '../lib/supabase'
import Mascot from './Mascot'

type Mode = 'accedi' | 'registrati' | 'recupero'

const redirectUrl = () => location.origin + location.pathname

export default function Auth() {
  const [mode, setMode] = useState<Mode>(() => (new URLSearchParams(location.search).get('invito') ? 'registrati' : 'accedi'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [invite, setInvite] = useState(() => new URLSearchParams(location.search).get('invito') ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(''); setInfo('')
    try {
      if (mode === 'accedi') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
      } else if (mode === 'registrati') {
        const code = invite.trim().toUpperCase()
        const { data: ok, error: e1 } = await supabase.rpc('check_app_invite', { p_code: code })
        if (e1) throw e1
        if (!ok) throw new Error('INVITO_NON_VALIDO')
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(), password,
          options: { data: { invite: code, display_name: name.trim() }, emailRedirectTo: redirectUrl() },
        })
        if (error) throw error
        if (!data.session) setInfo('Ci siamo quasi! Ti ho mandato una mail: apri il link per confermare l’account (guarda anche nello spam).')
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectUrl() })
        if (error) throw error
        setInfo('Se l’email è registrata, ti arriva un link per scegliere una nuova password.')
      }
    } catch (err) { setError(niceError(err)) } finally { setBusy(false) }
  }

  return (
    <div className="auth">
      <div className="hello">
        <Mascot mood="saluta" size={128} className="bob" />
        <div className="bubble">Ciao! Io mi ricordo le scadenze, tu ti godi la spesa.</div>
      </div>
      <h1 className="brand">Indispensapp</h1>
      <p className="tagline">La dispensa per sbadati distrattoni.</p>

      <form className="card form" onSubmit={submit}>
        {mode !== 'recupero' && (
          <div className="seg">
            <button type="button" className={mode === 'accedi' ? 'on' : ''} onClick={() => setMode('accedi')}>Accedi</button>
            <button type="button" className={mode === 'registrati' ? 'on' : ''} onClick={() => setMode('registrati')}>Ho un invito</button>
          </div>
        )}
        {mode === 'recupero' && <h3>Password dimenticata? Classico.</h3>}

        {mode === 'registrati' && (
          <>
            <label>Codice invito<input value={invite} onChange={e => setInvite(e.target.value)} placeholder="ABCD-1234" autoCapitalize="characters" required /></label>
            <label>Come ti chiami?<input value={name} onChange={e => setName(e.target.value)} placeholder="Il nome che vedranno in famiglia" maxLength={40} required /></label>
          </>
        )}
        <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required /></label>
        {mode !== 'recupero' && (
          <label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} minLength={6}
            autoComplete={mode === 'accedi' ? 'current-password' : 'new-password'} required /></label>
        )}

        {error && <p className="error">{error}</p>}
        {info && <p className="info">{info}</p>}

        <button className="btn primary" disabled={busy}>
          {busy ? 'Un attimo…' : mode === 'accedi' ? 'Entra in dispensa' : mode === 'registrati' ? 'Crea il mio account' : 'Mandami il link'}
        </button>
        {mode === 'accedi' && <button type="button" className="link" onClick={() => setMode('recupero')}>Ho dimenticato la password</button>}
        {mode === 'recupero' && <button type="button" className="link" onClick={() => setMode('accedi')}>Torna all’accesso</button>}
      </form>
      <p className="fineprint">Si entra solo su invito. Niente pubblicità, niente tracciamenti: solo i tuoi yogurt.</p>
    </div>
  )
}

export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) setError(niceError(error)); else onDone()
  }
  return (
    <div className="auth">
      <Mascot mood="felice" size={110} />
      <form className="card form" onSubmit={submit}>
        <h3>Scegli una nuova password</h3>
        <p className="muted">Stavolta magari segnala da qualche parte 😉</p>
        <label>Nuova password<input type="password" value={password} onChange={e => setPassword(e.target.value)} minLength={6} autoComplete="new-password" required /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Salvo…' : 'Salva'}</button>
      </form>
    </div>
  )
}
