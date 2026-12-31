import { useQuery } from '@tanstack/react-query'
import { db } from './lib'
import { useLive } from './live'
export type Option = { name: string; price_paisa: number }
export type Category = { id: number; name: string; sort: number }
export type Dish = { id: number; category_id: number; name: string; description: string; allergens: string; price_paisa: number; deal_paisa: number | null; deal_from: string | null; deal_to: string | null; prep_minutes: number; station: string; spice: number; vegetarian: boolean; signature: boolean; available: boolean; sizes: Option[]; addons: Option[]; image_url: string; sort: number }
export const money = (p: number) => `Rs ${(p / 100).toLocaleString('en-PK')}`
export function dealActive(d: Dish) {
  if (!d.deal_paisa) return false
  if (!d.deal_from || !d.deal_to) return true
  const t = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi', hourCycle: 'h23' })
  return d.deal_from <= d.deal_to ? t >= d.deal_from && t < d.deal_to : t >= d.deal_from || t < d.deal_to
}
export const useMenu = () => { useLive('menu', ['menu_items']); return useQuery({ queryKey: ['menu'], refetchInterval: 30000, queryFn: async () => {
  const [c, i] = await Promise.all([db.from('categories').select('*').order('sort').order('id'), db.from('menu_items').select('*').order('sort').order('id')])
  if (c.error) throw c.error
  if (i.error) throw i.error
  return { categories: c.data as Category[], dishes: i.data as Dish[] }
}}) }
export async function uploadImage(file: File) {
  const img = await createImageBitmap(file), k = Math.min(1, 1400 / img.width)
  const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0, c.width, c.height)
  const blob = await new Promise<Blob>((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Could not read the image')), 'image/jpeg', 0.8))
  const path = `${crypto.randomUUID()}.jpg`
  const { error } = await db.storage.from('media').upload(path, blob, { contentType: 'image/jpeg' })
  if (error) throw error
  return db.storage.from('media').getPublicUrl(path).data.publicUrl
}
