import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { db, useSettings } from './lib'
import { uploadImage } from './menu'

export function OfflineBanner() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update); window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  return online ? null : <p role="alert" className="card mb-4">You are offline. Nothing new can be sent until the internet returns.</p>
}

const tables = ['settings', 'profiles', 'categories', 'menu_items', 'dining_tables', 'table_sessions', 'orders', 'order_items', 'bills', 'payments', 'refunds', 'shifts', 'expenses', 'room_types', 'rooms', 'bookings', 'reservations', 'suppliers', 'ingredients', 'recipes', 'stock_moves', 'customers', 'coupons', 'attendance', 'events', 'event_payments', 'feedback', 'audit_log']

export function Backup() {
  const [msg, setMsg] = useState('')
  async function run() {
    const all: Record<string, unknown[]> = {}
    for (const name of tables) {
      setMsg(`Reading ${name}…`)
      all[name] = []
      for (let from = 0; ; from += 1000) {
        const query = db.from(name).select('*')
        const { data, error } = await query.order('id').range(from, from + 999)
        if (error) return setMsg(`Backup stopped at ${name}: ${error.message}`)
        all[name].push(...data)
        if (data.length < 1000) break
      }
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(all)], { type: 'application/json' }))
    a.download = `backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click(); URL.revokeObjectURL(a.href)
    setMsg('Backup downloaded. It holds private guest data, so keep it safe.')
  }
  return <div className="card"><h2>Backup</h2><button type="button" className="btn" onClick={run}>Download all data</button><p role="status">{msg}</p></div>
}

export function Branding() {
  const qc = useQueryClient(), s = useSettings()
  const [msg, setMsg] = useState('')
  async function save(patch: () => Promise<Record<string, string>>) {
    setMsg('Saving…')
    try {
      const { error } = await db.from('settings').update(await patch()).eq('id', 1).select().single()
      if (error) throw error
      setMsg('Saved.'); qc.invalidateQueries({ queryKey: ['settings'] })
    } catch (e) { setMsg(`Not saved: ${(e as Error).message}`) }
  }
  if (!s.data) return <p>Loading…</p>
  return <div className="card">
    <h2>Logo and colour</h2>
    <label>Logo<input className="field" type="file" accept="image/*" onChange={e => { const file = e.target.files?.[0]; if (file) save(async () => ({ logo_url: await uploadImage(file) })) }} /></label>
    {s.data.logo_url && <button type="button" className="btn me-2" onClick={() => save(async () => ({ logo_url: '' }))}>Remove logo</button>}
    <form className="flex flex-wrap gap-2 items-center mt-3" onSubmit={e => { e.preventDefault(); const accent = String(new FormData(e.currentTarget).get('accent')); save(async () => ({ accent })) }}>
      <input type="color" name="accent" aria-label="Accent colour" defaultValue={s.data.accent || '#d4af5a'} />
      <button className="btn">Save colour</button>
      <button type="button" className="btn" onClick={() => save(async () => ({ accent: '' }))}>Default colour</button>
    </form>
    <p role="status">{msg}</p>
  </div>
}
