import { useEffect, useState } from 'react'
import { getPrompt, isIOS, isMobile, isStandalone, runPrompt, snooze, snoozed } from '../lib/install'
import Mascot from './Mascot'

/** Invito a installare l'app, in cima alla dispensa. Si nasconde per una settimana con "Più tardi". */
export default function InstallBanner({ always = false }: { always?: boolean }) {
  const [, refresh] = useState(0)
  const [hidden, setHidden] = useState(() => !always && snoozed())
  const [steps, setSteps] = useState(false)

  useEffect(() => {
    const on = () => refresh(n => n + 1)
    addEventListener('installprompt-ready', on)
    return () => removeEventListener('installprompt-ready', on)
  }, [])

  if (isStandalone() || hidden) return null
  const ios = isIOS()
  const prompt = getPrompt()
  // sul computer lo mostriamo solo se il browser lo propone davvero
  if (!always && !isMobile() && !prompt) return null

  const safari = ios && /safari/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent)

  return (
    <div className="install">
      <div className="install-top">
        <Mascot mood="saluta" size={58} />
        <div>
          <b>Mettimi sulla schermata Home!</b>
          <p>Mi apri con un tocco, a tutto schermo, e ti mando le notifiche delle scadenze.</p>
        </div>
      </div>

      {!ios && prompt && (
        <div className="row-actions">
          <button className="btn primary small" onClick={() => runPrompt()}>Installa l’app</button>
          {!always && <button className="btn ghost small" onClick={() => { snooze(); setHidden(true) }}>Più tardi</button>}
        </div>
      )}

      {!ios && !prompt && (
        <>
          <ol className="steps">
            <li>Apri il menu del browser (i tre puntini <b>⋮</b> in alto a destra).</li>
            <li>Tocca <b>Installa app</b> oppure <b>Aggiungi a schermata Home</b>.</li>
          </ol>
          {!always && <button className="btn ghost small" onClick={() => { snooze(); setHidden(true) }}>Più tardi</button>}
        </>
      )}

      {ios && (
        <>
          {!steps && !always ? (
            <div className="row-actions">
              <button className="btn primary small" onClick={() => setSteps(true)}>Come si fa</button>
              <button className="btn ghost small" onClick={() => { snooze(); setHidden(true) }}>Più tardi</button>
            </div>
          ) : (
            <ol className="steps">
              {!safari && <li>Se non sei in <b>Safari</b>, apri lì questo indirizzo (funziona meglio).</li>}
              <li>Tocca <b>Condividi</b> <ShareIcon /> nella barra di Safari.</li>
              <li>Scorri e scegli <b>Aggiungi alla schermata Home</b>.</li>
              <li>Tocca <b>Aggiungi</b>, poi apri Indispensapp dall’icona del barattolo.</li>
            </ol>
          )}
        </>
      )}
    </div>
  )
}

function ShareIcon() {
  return (
    <svg className="share-ico" width="16" height="18" viewBox="0 0 16 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-label="icona Condividi">
      <path d="M8 1.5v11M4.5 5 8 1.5 11.5 5" /><path d="M5 8H3.2C2.5 8 2 8.5 2 9.2v8.1c0 .7.5 1.2 1.2 1.2h9.6c.7 0 1.2-.5 1.2-1.2V9.2c0-.7-.5-1.2-1.2-1.2H11" />
    </svg>
  )
}
