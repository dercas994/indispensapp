import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Product } from './types'

/** Prodotti attivi dell'hub, aggiornati in tempo reale quando un familiare cambia qualcosa. */
export function useProducts(hubId: string) {
  const [items, setItems] = useState<Product[] | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('products').select('*')
      .eq('hub_id', hubId).eq('status', 'attivo')
      .order('expires_on', { ascending: true, nullsFirst: false }).order('name')
    if (error) setError(error.message); else { setItems(data as Product[]); setError('') }
  }, [hubId])

  useEffect(() => {
    load()
    const ch = supabase.channel('prodotti-' + hubId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products', filter: `hub_id=eq.${hubId}` }, () => load())
      .subscribe()
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { supabase.removeChannel(ch); document.removeEventListener('visibilitychange', onVis) }
  }, [hubId, load])

  return { items, error, reload: load }
}
