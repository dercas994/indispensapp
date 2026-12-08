import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { supabase, niceError } from '../lib/supabase'
import type { Hub, ListItem } from '../lib/types'
import { categoryOf } from '../lib/categories'
import { IconCheck, IconPlus } from './Icons'
import { toast } from './Toast'

/** Lista della spesa condivisa dell'hub, aggiornata in tempo reale. */
export default function ShoppingList({ hub }: { hub: Hub }) {
  const [items, setItems] = useState<ListItem[] | null>(null)
  const [text, setText] = useState('')
  const [known, setKnown] = useState<{ name: string; category: string }[]>([])
  const [recent, setRecent] = useState<{ name: string; category: string }[]>([])

  const load = useCallback(async () => {
    const { data } = await supabase.from('shopping_list').select('*').eq('hub_id', hub.id).order('checked').order('created_at')
    setItems((data ?? []) as ListItem[])
  }, [hub.id])

  useEffect(() => {
    load()
    supabase.from('product_memory').select('name, category').eq('hub_id', hub.id).order('times', { ascending: false }).limit(200)
      .then(({ data }) => setKnown((data ?? []) as { name: string; category: string }[]))
    const since = new Date(Date.now() - 14 * 86400_000).toISOString()
    supabase.from('product_events').select('name, category, kind').eq('hub_id', hub.id).in('kind', ['consumato', 'buttato']).gte('created_at', since).order('created_at', { ascending: false }).limit(40)
      .then(({ data }) => {
        const seen = new Set<string>()
        setRecent(((data ?? []) as { name: string; category: string }[]).filter(e => { const k = e.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true }))
      })
    const ch = supabase.channel('lista-' + hub.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping_list', filter: `hub_id=eq.${hub.id}` }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [hub.id, load])

  const open = (items ?? []).filter(i => !i.checked)
  const done = (items ?? []).filter(i => i.checked)
  const inList = useMemo(() => new Set(open.map(i => i.name.toLowerCase())), [open])
  const suggestions = recent.filter(r => !inList.has(r.name.toLowerCase())).slice(0, 8)

  async function add(name: string, category?: string) {
    const clean = name.trim().slice(0, 80)
    if (!clean) return
    if (inList.has(clean.toLowerCase())) { toast('È già nella lista 📝'); return }
    const cat = category ?? known.find(k => k.name.toLowerCase() === clean.toLowerCase())?.category ?? 'altro'
    const { data: u } = await supabase.auth.getUser()
    const { error } = await supabase.from('shopping_list').insert({ hub_id: hub.id, name: clean, category: cat, added_by: u.user?.id })
    if (error) toast(niceError(error)); else load()
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    const t = text; setText('')
    await add(t)
  }
  async function toggle(i: ListItem) {
    setItems(l => l?.map(x => (x.id === i.id ? { ...x, checked: !x.checked } : x)) ?? null)
    const { error } = await supabase.from('shopping_list').update({ checked: !i.checked, checked_at: i.checked ? null : new Date().toISOString() }).eq('id', i.id)
    if (error) toast(niceError(error))
  }
  async function clearDone() {
    const ids = done.map(i => i.id)
    const { error } = await supabase.from('shopping_list').delete().in('id', ids)
    if (error) toast(niceError(error)); else load()
  }

  return (
    <div className="card list-card">
      <div className="session-head">
        <h3>Lista della spesa</h3>
        <small className="muted">{open.length ? `${open.length} da prendere` : 'vuota'}</small>
      </div>

      <form className="inline-form" onSubmit={submit}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder="Cosa manca? (latte, pane…)" list="lista-noti" maxLength={80} />
        <button className="btn primary small" aria-label="Aggiungi"><IconPlus size={18} /></button>
        <datalist id="lista-noti">{known.map(k => <option key={k.name} value={k.name} />)}</datalist>
      </form>

      {suggestions.length > 0 && (
        <div className="suggest">
          <small className="muted">Finiti di recente:</small>
          <div className="chips-row">
            {suggestions.map(s => <button key={s.name} className="chip" onClick={() => add(s.name, s.category)}>＋ {s.name}</button>)}
          </div>
        </div>
      )}

      {items === null && <p className="muted">Carico…</p>}
      {items && open.length === 0 && <p className="muted">Niente da comprare. Il frigo è pieno o sei solo ottimista? 🤔</p>}
      <ul className="list">
        {open.map(i => (
          <li key={i.id}>
            <button className="list-item" onClick={() => toggle(i)}>
              <span className="tick" />
              <span className="list-emoji">{categoryOf(i.category).emoji}</span>
              <span className="list-name">{i.name}</span>
            </button>
          </li>
        ))}
      </ul>

      {done.length > 0 && (
        <>
          <div className="session-head done-head">
            <small className="muted">Già presi ({done.length})</small>
            <button className="link" onClick={clearDone}>Togli i presi</button>
          </div>
          <ul className="list">
            {done.map(i => (
              <li key={i.id}>
                <button className="list-item done" onClick={() => toggle(i)}>
                  <span className="tick on"><IconCheck size={14} /></span>
                  <span className="list-emoji">{categoryOf(i.category).emoji}</span>
                  <span className="list-name">{i.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="fineprint">Quando metti via una spesa fotografata (scheda Spesa), quello che hai comprato si spunta da solo.</p>
    </div>
  )
}
