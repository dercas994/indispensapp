import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import type { Hub, Profile } from './lib/types'
import Auth, { NewPassword } from './components/Auth'
import HubSetup from './components/HubSetup'
import Pantry from './components/Pantry'
import CalendarView from './components/CalendarView'
import Shopping from './components/Shopping'
import Settings from './components/Settings'
import Logo from './components/Logo'
import { Toaster } from './components/Toast'
import Mascot from './components/Mascot'
import { IconCalendar, IconCamera, IconJar, IconList, IconSliders } from './components/Icons'
import ShoppingList from './components/ShoppingList'
import type { ReactNode } from 'react'

type Tab = 'dispensa' | 'calendario' | 'lista' | 'spesa' | 'altro'
const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'dispensa', label: 'Dispensa', icon: <IconJar /> },
  { id: 'calendario', label: 'Scadenze', icon: <IconCalendar /> },
  { id: 'lista', label: 'Lista', icon: <IconList /> },
  { id: 'spesa', label: 'Spesa', icon: <IconCamera /> },
  { id: 'altro', label: 'Altro', icon: <IconSliders /> },
]

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [recovery, setRecovery] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [hubs, setHubs] = useState<Hub[] | null>(null)
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) as Tab) || 'dispensa')

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((ev, s) => {
      if (ev === 'PASSWORD_RECOVERY') setRecovery(true)
      setSession(s)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    const onHash = () => { const t = location.hash.slice(1) as Tab; if (TABS.some(x => x.id === t)) setTab(t) }
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  const reload = useCallback(async () => {
    if (!session) return
    const [{ data: p }, { data: h }] = await Promise.all([
      supabase.from('profiles').select('id, display_name, current_hub').eq('id', session.user.id).maybeSingle(),
      supabase.from('hubs').select('*').order('created_at'),
    ])
    setProfile(p as Profile | null)
    setHubs((h ?? []) as Hub[])
  }, [session])

  useEffect(() => { if (session) reload(); else { setProfile(null); setHubs(null) } }, [session, reload])

  const go = (t: Tab) => { setTab(t); history.replaceState(null, '', '#' + t) }

  if (session === undefined) return <Splash />
  if (recovery && session) return <NewPassword onDone={() => setRecovery(false)} />
  if (!session) return <Auth />
  if (!hubs || !profile) return <Splash />
  if (hubs.length === 0) return <HubSetup onDone={reload} />

  const hub = hubs.find(h => h.id === profile.current_hub) ?? hubs[0]
  const switchHub = async (id: string) => {
    await supabase.from('profiles').update({ current_hub: id }).eq('id', profile.id)
    reload()
  }

  return (
    <div className="app">
      <header className="topbar">
        <Logo size={36} />
        <div className="topbar-title">
          <b>Indispensapp</b>
          <span>{hub.emoji} {hub.name}</span>
        </div>
        <button className="avatar" onClick={() => go('altro')} aria-label="Il tuo profilo">{(profile.display_name || '?').slice(0, 1).toUpperCase()}</button>
      </header>
      <main className="content">
        {tab === 'dispensa' && <Pantry hub={hub} />}
        {tab === 'calendario' && <CalendarView hub={hub} />}
        {tab === 'lista' && <ShoppingList hub={hub} />}
        {tab === 'spesa' && <Shopping hub={hub} onGoSettings={() => go('altro')} />}
        {tab === 'altro' && <Settings session={session} profile={profile} hub={hub} hubs={hubs} onSwitchHub={switchHub} onChanged={reload} />}
      </main>
      <nav className="tabbar">
        {TABS.map(t => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => go(t.id)}>
            <span className="tab-icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <Toaster />
    </div>
  )
}

function Splash() {
  return <div className="splash"><Mascot mood="sbadato" size={130} className="bob" /><p>Sto cercando le chiavi della dispensa…</p></div>
}
