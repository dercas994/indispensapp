import type { Location } from './types'

/** Categorie con emoji, posizione tipica e durata indicativa (giorni) se la data non si legge. */
export interface Category { id: string; label: string; emoji: string; where: Location; days: number }

export const CATEGORIES: Category[] = [
  { id: 'latticini', label: 'Latte e latticini', emoji: '🥛', where: 'frigo', days: 7 },
  { id: 'formaggi', label: 'Formaggi', emoji: '🧀', where: 'frigo', days: 21 },
  { id: 'uova', label: 'Uova', emoji: '🥚', where: 'frigo', days: 28 },
  { id: 'carne', label: 'Carne', emoji: '🥩', where: 'frigo', days: 3 },
  { id: 'pesce', label: 'Pesce', emoji: '🐟', where: 'frigo', days: 2 },
  { id: 'salumi', label: 'Salumi', emoji: '🥓', where: 'frigo', days: 10 },
  { id: 'frutta', label: 'Frutta', emoji: '🍎', where: 'frigo', days: 7 },
  { id: 'verdura', label: 'Verdura', emoji: '🥦', where: 'frigo', days: 6 },
  { id: 'pronti', label: 'Piatti pronti', emoji: '🍱', where: 'frigo', days: 4 },
  { id: 'surgelati', label: 'Surgelati', emoji: '🧊', where: 'freezer', days: 180 },
  { id: 'pane', label: 'Pane e forno', emoji: '🥖', where: 'dispensa', days: 4 },
  { id: 'pasta', label: 'Pasta, riso, cereali', emoji: '🍝', where: 'dispensa', days: 365 },
  { id: 'scatolame', label: 'Scatolame', emoji: '🥫', where: 'dispensa', days: 730 },
  { id: 'dolci', label: 'Dolci e snack', emoji: '🍪', where: 'dispensa', days: 120 },
  { id: 'condimenti', label: 'Condimenti e salse', emoji: '🫙', where: 'dispensa', days: 240 },
  { id: 'bevande', label: 'Bevande', emoji: '🧃', where: 'dispensa', days: 180 },
  { id: 'altro', label: 'Altro', emoji: '📦', where: 'dispensa', days: 30 },
]

export const categoryOf = (id: string) => CATEGORIES.find(c => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1]
