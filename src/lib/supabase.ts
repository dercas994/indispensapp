import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL as string, import.meta.env.VITE_SUPABASE_ANON_KEY as string, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

/** Trasforma gli errori del database in frasi umane (e un po' sceme). */
export function niceError(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e)
  if (/INVITO_NON_VALIDO|Database error saving new user/i.test(m)) return 'Codice invito non valido o già usato. Chiedine uno nuovo a chi ti ha invitato.'
  if (/CODICE_HUB_NON_VALIDO/.test(m)) return 'Questo codice hub non esiste. Controlla di averlo copiato bene (niente spazi furbetti).'
  if (/CHIAVE_NON_VALIDA/.test(m)) return 'Questa non sembra una chiave Gemini. Copiala di nuovo da Google AI Studio.'
  if (/Invalid login credentials/i.test(m)) return 'Email o password sbagliate. Succede ai migliori sbadati.'
  if (/Email not confirmed/i.test(m)) return 'Devi ancora confermare l’email: controlla la posta (anche lo spam).'
  if (/User already registered/i.test(m)) return 'Con questa email c’è già un account: prova ad accedere.'
  if (/Password should be/i.test(m)) return 'La password deve avere almeno 6 caratteri.'
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Niente connessione. Il frigo è offline? 📡'
  return m
}
