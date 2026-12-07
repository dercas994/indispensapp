import { supabase, niceError } from '../lib/supabase'
import { toast } from './Toast'

/** Messaggio con "Annulla" che riporta il prodotto com'era. */
export function undoToast(eventId: string, text: string) {
  toast(text, async () => {
    const { error } = await supabase.rpc('undo_event', { p_event: eventId })
    toast(error ? niceError(error) : 'Annullato ↩️')
  })
}
