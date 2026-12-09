import { useEffect, useState } from 'react'
import { supabase, niceError } from '../lib/supabase'
import { disablePush, enablePush, pushState, testPush, type PushState } from '../lib/push'
import { toast } from './Toast'

const HOURS = [7, 8, 9, 10, 12, 13, 18, 19, 20, 21]

export default function PushSettings({ userId }: { userId: string }) {
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [expiry, setExpiry] = useState(true)
  const [hour, setHour] = useState(9)
  const [weekly, setWeekly] = useState(true)

  useEffect(() => {
    pushState().then(setState)
    supabase.from('profiles').select('notify_expiry, notify_hour, notify_weekly').eq('id', userId).maybeSingle().then(({ data }) => {
      if (data) { setExpiry(data.notify_expiry); setHour(data.notify_hour); setWeekly(data.notify_weekly) }
    })
  }, [userId])

  async function turnOn() {
    setBusy(true)
    try { await enablePush(); setState('on'); toast('Notifiche attive! Ora ti tengo d’occhio 👀') } catch (e) { toast(niceError(e)); setState(await pushState()) }
    setBusy(false)
  }
  async function turnOff() {
    setBusy(true); await disablePush(); setState('off'); setBusy(false)
  }
  async function test() {
    setBusy(true)
    try { const n = await testPush(); toast(n ? 'Inviata! Dovrebbe arrivare tra un attimo.' : 'Nessun dispositivo iscritto: riattiva le notifiche.') } catch (e) { toast(niceError(e)) }
    setBusy(false)
  }
  async function save(p: { notify_expiry?: boolean; notify_hour?: number; notify_weekly?: boolean }) {
    const { error } = await supabase.from('profiles').update(p).eq('id', userId)
    if (error) toast(niceError(error))
  }

  return (
    <div className="card">
      <h3>Notifiche</h3>
      {state === null && <p className="muted">Controllo…</p>}
      {state === 'ios-install' && <p>Su iPhone le notifiche arrivano solo se l’app è sulla schermata Home: in Safari tocca <b>Condividi</b>, poi <b>Aggiungi alla schermata Home</b>, aprila da lì e torna qui.</p>}
      {state === 'unsupported' && <p className="muted">Questo browser non supporta le notifiche. Prova con Chrome, Edge o Safari aggiornati.</p>}
      {state === 'denied' && <p>Le notifiche sono bloccate per questo sito. Riattivale dalle impostazioni del browser (il lucchetto vicino all’indirizzo), poi ricarica la pagina.</p>}
      {state === 'off' && (
        <>
          <p>Ti avviso quando la spesa è pronta da controllare e quando qualcosa sta per scadere.</p>
          <button className="btn primary" disabled={busy} onClick={turnOn}>Attiva su questo dispositivo</button>
        </>
      )}
      {state === 'on' && (
        <>
          <p>Attive su questo dispositivo.</p>
          <div className="row-actions">
            <button className="btn small" disabled={busy} onClick={test}>Mandami una prova</button>
            <button className="btn small ghost" disabled={busy} onClick={turnOff}>Disattiva</button>
          </div>
        </>
      )}
      <h4>Avvisi scadenze</h4>
      <label className="toggle">
        <input type="checkbox" checked={expiry} onChange={e => { setExpiry(e.target.checked); save({ notify_expiry: e.target.checked }) }} />
        <span>Ogni giorno, se qualcosa scade oggi o domani</span>
      </label>
      <label className="toggle">
        <input type="checkbox" checked={weekly} onChange={e => { setWeekly(e.target.checked); save({ notify_weekly: e.target.checked }) }} />
        <span>Il lunedì, il riepilogo delle scadenze della settimana</span>
      </label>
      {(expiry || weekly) && (
        <label>Alle ore
          <select value={hour} onChange={e => { const h = Number(e.target.value); setHour(h); save({ notify_hour: h }) }}>
            {HOURS.map(h => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
          </select>
        </label>
      )}
    </div>
  )
}
