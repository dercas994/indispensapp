export type Location = 'frigo' | 'dispensa' | 'freezer'
export type ExpirySource = 'letta' | 'stimata' | 'manuale'

export interface Profile { id: string; display_name: string; current_hub: string | null }
export interface Hub { id: string; name: string; emoji: string; owner_id: string; join_code: string; created_at: string }
export interface Member { hub_id: string; user_id: string; role: 'proprietario' | 'membro'; joined_at: string; profiles?: { display_name: string } | null }

export interface Product {
  id: string
  hub_id: string
  name: string
  brand: string
  size: string
  category: string
  barcode: string | null
  quantity: number
  location: Location
  expires_on: string | null
  expiry_source: ExpirySource | null
  opened_on: string | null
  thumb_path: string | null
  notes: string
  frozen_on: string | null
  freezer_tip: string
  price: number | null
  price_source: 'scontrino' | 'manuale' | 'casa' | 'comunita' | null
  status: 'attivo' | 'consumato' | 'buttato'
  added_by: string | null
  created_at: string
  updated_at: string
}

export interface Invite { code: string; note: string; created_at: string; used_email: string | null; used_at: string | null }

export const LOCATIONS: { id: Location; label: string; emoji: string }[] = [
  { id: 'frigo', label: 'Frigo', emoji: '🧊' },
  { id: 'dispensa', label: 'Dispensa', emoji: '🗄️' },
  { id: 'freezer', label: 'Freezer', emoji: '❄️' },
]

export interface ListItem { id: string; hub_id: string; name: string; category: string; qty: string; checked: boolean; created_at: string; checked_at: string | null }
