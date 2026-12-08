import { supabase, niceError } from '../lib/supabase'
import { toast } from './Toast'

/** Messaggio con "Annulla" che riporta il prodotto com'era (e un'azione in più, se serve). */
export function undoToast(eventId: string, text: string, extra?: { label: string; run: () => void }) {
  toast(text, async () => {
    const { error } = await supabase.rpc('undo_event', { p_event: eventId })
    toast(error ? niceError(error) : 'Annullato ↩️')
  }, extra)
}

/** Aggiunge un prodotto alla lista della spesa dell'hub (se non c'è già). */
export async function addToList(hubId: string, name: string, category = 'altro') {
  const clean = name.trim().slice(0, 80)
  const { data: existing } = await supabase.from('shopping_list').select('id').eq('hub_id', hubId).eq('checked', false).ilike('name', clean).limit(1)
  if (existing?.length) { toast(`«${clean}» è già nella lista 📝`); return }
  const { data: u } = await supabase.auth.getUser()
  const { error } = await supabase.from('shopping_list').insert({ hub_id: hubId, name: clean, category, added_by: u.user?.id })
  toast(error ? niceError(error) : `«${clean}» aggiunto alla lista della spesa 🛒`)
}
