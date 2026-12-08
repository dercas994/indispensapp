import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Hub } from '../lib/types'
import Sheet from './Sheet'
import Mascot from './Mascot'
import { addToList } from './actions'

interface Recipe { title: string; minutes: number; why?: string; uses: string[]; buy: string[]; steps: string[] }

/** "Cosa cucino?": 3 idee per usare quello che sta per scadere. */
export default function RecipesSheet({ hub, onClose }: { hub: Hub; onClose: () => void }) {
  const [data, setData] = useState<{ recipes: Recipe[]; message?: string } | null>(null)
  const [open, setOpen] = useState(0)

  const load = () => {
    setData(null)
    supabase.functions.invoke('consigli', { body: { action: 'ricette', hub_id: hub.id } }).then(({ data, error }) => {
      setData(error ? { recipes: [], message: 'Il barattolo non riesce a pensare in questo momento. Riprova tra poco.' } : data)
    })
  }
  useEffect(load, [hub.id])

  return (
    <Sheet title="Cosa cucino?" onClose={onClose}>
      {!data && (
        <div className="working"><Mascot mood="felice" size={70} className="bob" /><p>Apro il frigo e penso a qualcosa di buono… 🍳</p></div>
      )}
      {data && !data.recipes.length && (
        <div className="working"><Mascot mood="sbadato" size={70} /><p>{data.message ?? 'Nessuna idea, stavolta.'}</p></div>
      )}
      {data && data.recipes.length > 0 && (
        <div className="recipes">
          {data.recipes.map((r, i) => (
            <article key={i} className={'recipe' + (open === i ? ' open' : '')}>
              <button className="recipe-head" onClick={() => setOpen(open === i ? -1 : i)}>
                <b>{r.title}</b>
                <span className="badge">{r.minutes} min</span>
              </button>
              {r.why && <p className="muted">{r.why}</p>}
              <div className="chips-row">{r.uses.map(u => <span key={u} className="chip use">{u}</span>)}</div>
              {open === i && (
                <>
                  {r.buy.length > 0 && (
                    <p className="buy">Da comprare: {r.buy.join(', ')}{' '}
                      <button className="link" onClick={() => r.buy.forEach(b => addToList(hub.id, b))}>aggiungi alla lista</button></p>
                  )}
                  <ol className="steps">{r.steps.map((s, j) => <li key={j}>{s}</li>)}</ol>
                </>
              )}
            </article>
          ))}
          <button className="btn ghost" onClick={load}>Altre idee</button>
        </div>
      )}
    </Sheet>
  )
}
