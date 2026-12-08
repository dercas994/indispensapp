import { supabase } from './supabase'

/** Stessa chiave della funzione SQL price_key: nome | marca | formato (senza spazi). */
export const priceKey = (name: string, brand: string, size: string) =>
  [name.trim().replace(/\s+/g, ' ').toLowerCase(), brand.trim().replace(/\s+/g, ' ').toLowerCase(), size.replace(/\s+/g, '').replace(/,/g, '.').toLowerCase()].join('|')

export const eur = (n: number) => n.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })

export const SOURCE_LABEL: Record<string, string> = {
  scontrino: 'dallo scontrino',
  manuale: 'scritto da te',
  casa: 'pagato l’ultima volta',
  comunita: 'prezzo medio della comunità',
}

/** Prezzo medio condiviso da tutte le case per questo prodotto preciso (se c'è). */
export async function communityPrice(name: string, brand: string, size: string) {
  if (!name.trim()) return null
  const { data } = await supabase.from('price_catalog').select('median, samples').eq('key', priceKey(name, brand, size)).maybeSingle()
  return data ? { median: Number(data.median), samples: data.samples as number } : null
}
