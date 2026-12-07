import { useEffect, useState } from 'react'
import { supabase } from './supabase'

const cache = new Map<string, { url: string; exp: number }>()

/** Indirizzi temporanei (firmati) per le miniature private. */
export function useThumbs(paths: (string | null | undefined)[]) {
  const key = [...new Set(paths.filter(Boolean) as string[])].sort().join('|')
  const [, setTick] = useState(0)
  useEffect(() => {
    const list = key ? key.split('|') : []
    const need = list.filter(p => !cache.has(p) || cache.get(p)!.exp < Date.now())
    if (!need.length) return
    let alive = true
    supabase.storage.from('miniature').createSignedUrls(need, 3600).then(({ data }) => {
      for (const d of data ?? []) if (d.path && d.signedUrl) cache.set(d.path, { url: d.signedUrl, exp: Date.now() + 3500_000 })
      if (alive) setTick(t => t + 1)
    })
    return () => { alive = false }
  }, [key])
  return (p: string | null | undefined) => (p ? cache.get(p)?.url : undefined)
}
