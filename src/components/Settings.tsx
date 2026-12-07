import { useEffect, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, niceError } from '../lib/supabase'
import type { Hub, Invite, Member, Profile } from '../lib/types'
import HubSetup from './HubSetup'
import GeminiKey from './GeminiKey'
import PushSettings from './PushSettings'
import { toast } from './Toast'

const SITE = 'https://dercas994.github.io/indispensapp/'

/** Il browser offre l'installazione (Android/Chrome/Edge): la teniamo da parte per il bottone. */
interface InstallPrompt extends Event { prompt: () => Promise<void> }
let deferredPrompt: InstallPrompt | null = null
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); deferredPrompt = e as InstallPrompt
  dispatchEvent(new Event('installprompt-ready'))
})

async function share(text: string) {
  try {
    if (navigator.share) { await navigator.share({ text }); return }
  } catch { /* annullato */ }
  try { await navigator.clipboard.writeText(text); toast('Copiato negli appunti 📋') } catch { toast(text) }
}

export default function Settings({ session, profile, hub, hubs, onSwitchHub, onChanged }:
  { session: Session; profile: Profile; hub: Hub; hubs: Hub[]; onSwitchHub: (id: string) => void; onChanged: () => void }) {
  const me = session.user.id
  const isOwner = hub.owner_id === me
  const [members, setMembers] = useState<Member[]>([])
  const [name, setName] = useState(profile.display_name)
  const [hubName, setHubName] = useState(hub.name)
  const [admin, setAdmin] = useState(false)
  const [newHub, setNewHub] = useState(false)

  useEffect(() => {
    setHubName(hub.name)
    supabase.from('hub_members').select('hub_id, user_id, role, joined_at').eq('hub_id', hub.id).order('joined_at').then(async ({ data }) => {
      const list = (data ?? []) as Member[]
      const { data: profs } = await supabase.from('profiles').select('id, display_name').in('id', list.map(m => m.user_id))
      setMembers(list.map(m => ({ ...m, profiles: (profs ?? []).find(p => p.id === m.user_id) ?? null })))
    })
  }, [hub.id, hub.name])
  useEffect(() => { supabase.rpc('is_app_admin').then(({ data }) => setAdmin(!!data)) }, [])

  async function saveName(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('profiles').update({ display_name: name.trim().slice(0, 40) }).eq('id', me)
    toast(error ? niceError(error) : 'Nome aggiornato'); onChanged()
  }
  async function saveHubName(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('hubs').update({ name: hubName.trim().slice(0, 40) }).eq('id', hub.id)
    toast(error ? niceError(error) : 'Hub rinominato'); onChanged()
  }
  async function regenerate() {
    if (!confirm('Generare un nuovo codice? Quello vecchio smette di funzionare (chi è già dentro resta).')) return
    const { error } = await supabase.rpc('regenerate_hub_code', { p_hub: hub.id })
    if (error) toast(niceError(error)); else onChanged()
  }
  async function removeMember(m: Member) {
    if (!confirm(`Togliere ${m.profiles?.display_name || 'questa persona'} dall’hub?`)) return
    const { error } = await supabase.rpc('remove_hub_member', { p_hub: hub.id, p_user: m.user_id })
    if (error) toast(niceError(error)); else setMembers(ms => ms.filter(x => x.user_id !== m.user_id))
  }
  async function leaveOrDelete() {
    if (isOwner) {
      if (!confirm(`Eliminare l’hub “${hub.name}” con TUTTI i suoi prodotti? Non si torna indietro.`)) return
      const { error } = await supabase.from('hubs').delete().eq('id', hub.id)
      if (error) toast(niceError(error)); else onChanged()
    } else {
      if (!confirm(`Uscire dall’hub “${hub.name}”?`)) return
      const { error } = await supabase.rpc('leave_hub', { p_hub: hub.id })
      if (error) toast(niceError(error)); else onChanged()
    }
  }

  const code = hub.join_code.slice(0, 3) + '-' + hub.join_code.slice(3)

  return (
    <section>
      <div className="card">
        <h3>{hub.emoji} {hub.name}</h3>
        {hubs.length > 1 && (
          <label>Hub attivo
            <select value={hub.id} onChange={e => onSwitchHub(e.target.value)}>
              {hubs.map(h => <option key={h.id} value={h.id}>{h.emoji} {h.name}</option>)}
            </select>
          </label>
        )}
        {isOwner && (
          <form className="inline-form" onSubmit={saveHubName}>
            <input value={hubName} onChange={e => setHubName(e.target.value)} maxLength={40} aria-label="Nome dell’hub" />
            <button className="btn small" disabled={hubName.trim() === hub.name || !hubName.trim()}>Rinomina</button>
          </form>
        )}
        <div className="code-box">
          <span className="muted">Codice per far entrare la famiglia</span>
          <b className="code">{code}</b>
          <div className="row-actions">
            <button className="btn small" onClick={() => share(`Entra nella nostra dispensa su Indispensapp! Codice hub: ${code}\n${SITE}`)}>Condividi</button>
            {isOwner && <button className="btn small ghost" onClick={regenerate}>Nuovo codice</button>}
          </div>
        </div>
        <h4>Chi c’è ({members.length})</h4>
        <ul className="members">
          {members.map(m => (
            <li key={m.user_id}>
              <span>{m.role === 'proprietario' ? '👑' : '🙂'} {m.profiles?.display_name || 'Sbadato anonimo'}{m.user_id === me ? ' (tu)' : ''}</span>
              {isOwner && m.user_id !== me && <button className="btn small ghost" onClick={() => removeMember(m)}>Togli</button>}
            </li>
          ))}
        </ul>
        <div className="row-actions">
          <button className="btn small" onClick={() => setNewHub(v => !v)}>{newHub ? 'Chiudi' : '＋ Altro hub'}</button>
          <button className="btn small danger ghost" onClick={leaveOrDelete}>{isOwner ? 'Elimina hub' : 'Esci dall’hub'}</button>
        </div>
        {newHub && <HubSetup compact onDone={() => { setNewHub(false); onChanged() }} />}
      </div>

      <PushSettings userId={me} />
      <GeminiKey />

      <div className="card">
        <h3>Il tuo profilo</h3>
        <form className="inline-form" onSubmit={saveName}>
          <input value={name} onChange={e => setName(e.target.value)} maxLength={40} aria-label="Il tuo nome" />
          <button className="btn small" disabled={name.trim() === profile.display_name || !name.trim()}>Salva</button>
        </form>
        <p className="muted">{session.user.email}</p>
        <button className="btn ghost" onClick={() => supabase.auth.signOut()}>Esci</button>
      </div>

      <InstallCard />
      {admin && <Invites />}
      <p className="fineprint center">Indispensapp · by Dercas · v0.1</p>
    </section>
  )
}

function InstallCard() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(deferredPrompt)
  useEffect(() => {
    const on = () => setPrompt(deferredPrompt)
    addEventListener('installprompt-ready', on)
    return () => removeEventListener('installprompt-ready', on)
  }, [])
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
  if (standalone) return null
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  async function install() {
    if (!prompt) return
    await prompt.prompt()
    deferredPrompt = null; setPrompt(null)
  }
  return (
    <div className="card">
      <h3>Installa l’app</h3>
      {ios ? (
        <p>Su iPhone apri questa pagina con <b>Safari</b>, tocca <b>Condividi</b> e poi <b>Aggiungi alla schermata Home</b>. Così si apre a tutto schermo e riceverai anche le notifiche.</p>
      ) : prompt ? (
        <>
          <p>Mettila sulla schermata Home: si apre a tutto schermo come un’app vera.</p>
          <button className="btn primary" onClick={install}>Installa Indispensapp</button>
        </>
      ) : (
        <p>Dal menu del browser (i tre puntini in Chrome) scegli <b>Installa app</b> oppure <b>Aggiungi a schermata Home</b>.</p>
      )}
    </div>
  )
}

function Invites() {
  const [list, setList] = useState<Invite[]>([])
  const [note, setNote] = useState('')
  const load = () => supabase.from('app_invites').select('code, note, created_at, used_email, used_at').order('created_at', { ascending: false })
    .then(({ data }) => setList((data ?? []) as Invite[]))
  useEffect(() => { load() }, [])

  async function create(e: FormEvent) {
    e.preventDefault()
    const { data, error } = await supabase.rpc('create_app_invite', { p_note: note.trim() })
    if (error) { toast(niceError(error)); return }
    setNote(''); load()
    const c = (data as Invite).code
    share(`Ti invito su Indispensapp, la dispensa per sbadati! Codice invito: ${c}\n${SITE}?invito=${c}`)
  }
  async function remove(code: string) {
    const { error } = await supabase.rpc('delete_app_invite', { p_code: code })
    if (error) toast(niceError(error)); else load()
  }

  return (
    <div className="card">
      <h3>Inviti</h3>
      <p className="muted">Solo tu, come amministratore, puoi crearli.</p>
      <form className="inline-form" onSubmit={create}>
        <input value={note} onChange={e => setNote(e.target.value)} placeholder="Per chi è? (es. mamma)" maxLength={80} />
        <button className="btn small primary">Crea invito</button>
      </form>
      <ul className="members">
        {list.map(i => (
          <li key={i.code}>
            <span><b className="code small">{i.code}</b> {i.note && <span className="muted">per {i.note}</span>}<br />
              <small className="muted">{i.used_at ? `usato da ${i.used_email}` : 'libero'}</small></span>
            {!i.used_at && <span className="row-actions">
              <button className="btn small ghost" onClick={() => share(`Codice invito Indispensapp: ${i.code}\n${SITE}?invito=${i.code}`)}>Condividi</button>
              <button className="btn small danger ghost" onClick={() => remove(i.code)}>✕</button>
            </span>}
          </li>
        ))}
        {list.length === 0 && <li className="muted">Nessun invito ancora.</li>}
      </ul>
    </div>
  )
}
