import { createClient } from '@supabase/supabase-js'
import { useQuery } from '@tanstack/react-query'
const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const configured = Boolean(url && key)
export const db = createClient(url || 'http://localhost', key || 'missing')
export const roles = ['owner','manager','waiter','cook','cashier','receptionist','housekeeping','customer'] as const
export type Role = typeof roles[number]
export type Profile = { id: string; full_name: string; role: Role; active: boolean }
export type Settings = { restaurant_name: string; hotel_name: string; phone: string; address: string; hours: string; tax_bp: number; service_bp: number; receipt_footer: string; hero_url: string; discount_limit_bp: number; logo_url: string; accent: string }
export const place = (s: { label?: string | null; dining_tables?: { number: number } | null }) => s.label ?? `Table ${s.dining_tables?.number}`
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: async () => {
  const { data, error } = await db.from('settings').select('*').single()
  if (error) throw error
  return data as Settings
}})
