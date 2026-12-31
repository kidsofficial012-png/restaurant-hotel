import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { db, place } from './lib'
import { beep, enableSound, useLive } from './live'
type Item = { id: number; name: string; detail: string; note: string; qty: number; prep_minutes: number; station: string; allergens: string; ready: boolean }
type Ticket = { id: number; status: string; created_at: string; due_at: string | null; target_minutes: number | null; order_items: Item[]; table_sessions: { label: string | null; dining_tables: { number: number } | null } }
const clock = (ms: number) => { const s = Math.floor(Math.abs(ms) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
const longest = (t: Ticket) => t.target_minutes ?? Math.max(0, ...t.order_items.map(i => i.prep_minutes))
const deadline = (t: Ticket) => t.due_at ? Date.parse(t.due_at) : Date.parse(t.created_at) + longest(t) * 60000

export default function Kitchen({ canTime = false }: { canTime?: boolean }) {
  const qc = useQueryClient()
  useLive('kitchen', ['orders', 'order_items'])
  const [station, setStation] = useState(''), [msg, setMsg] = useState(''), [now, setNow] = useState(Date.now())
  const offset = useQuery({ queryKey: ['offset'], refetchInterval: 300000, queryFn: async () => {
    const { data, error } = await db.rpc('server_now')
    if (error) throw error
    return Date.parse(data as string) - Date.now()
  }})
  const q = useQuery({ queryKey: ['kitchen'], refetchInterval: 4000, queryFn: async () => {
    const { data, error } = await db.from('orders').select('id,status,created_at,due_at,target_minutes,order_items(id,name,detail,note,qty,prep_minutes,station,allergens,ready),table_sessions(label,dining_tables(number))').in('status', ['pending', 'accepted', 'preparing'])
    if (error) throw error
    return data as unknown as Ticket[]
  }})
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const time = now + (offset.data ?? 0), seen = useRef<Set<string> | null>(null)
  const late = q.data?.filter(t => t.due_at && Date.parse(t.due_at) < time) ?? []
  useEffect(() => {
    if (!q.data) return
    const keys = [...q.data.map(t => `new${t.id}`), ...late.map(t => `late${t.id}`)]
    if (seen.current && keys.some(k => !seen.current!.has(k))) beep()
    seen.current = new Set(keys)
  }, [q.data, late.length])
  async function act(p_order: number, p_action: string, more: { p_item?: number; p_minutes?: number } = {}) {
    const { error } = await db.rpc('kitchen_action', { p_order, p_action, ...more })
    setMsg(error ? `Not done: ${error.message}` : 'Done.')
    qc.invalidateQueries({ queryKey: ['kitchen'] })
  }
  if (q.isPending) return <p>Loading tickets…</p>
  if (!q.data) return <p role="alert">Could not load tickets: {q.error?.message}</p>
  const stations = [...new Set(q.data.flatMap(t => t.order_items.map(i => i.station)))]
  const shown = q.data.filter(t => !station || t.order_items.some(i => i.station === station)).sort((a, b) => deadline(a) - deadline(b))
  return <div className="card">
    <h2>Kitchen, {shown.length} open{late.length > 0 && `, ${late.length} late`}</h2>
    {q.error && <p role="alert">Connection lost. This list may be old.</p>}
    <div className="flex flex-wrap gap-3 mb-3">
      <button type="button" className="btn" onClick={enableSound}>Turn on sound</button>
      <select className="btn" aria-label="Station" value={station} onChange={e => setStation(e.target.value)}><option value="">All stations</option>{stations.map(s => <option key={s}>{s}</option>)}</select>
    </div>
    <p role="status">{msg}</p>
    <div className="grid gap-4 sm:grid-cols-2">{shown.map(t => {
      const left = t.due_at ? Date.parse(t.due_at) - time : null
      const color = left === null ? 'var(--line)' : left < 0 ? '#e5484d' : left < longest(t) * 15000 ? '#d98e04' : '#2e9e5b'
      return <article key={t.id} className="card" style={{ borderColor: color, borderWidth: 4 }}>
        <h2>{place(t.table_sessions)}, order {t.id}</h2>
        <p className="text-3xl mb-3" style={{ color: left === null ? undefined : color }}>{left === null ? `New, ${longest(t)} min` : left < 0 ? `Late by ${clock(left)}` : `${clock(left)} left`}</p>
        {t.order_items.filter(i => !station || i.station === station).map(i => <div key={i.id} className="py-2">
          <p className="text-xl">{i.qty} × {i.name} {[i.detail, i.note].filter(Boolean).join(', ')}{i.ready && ', ready'}</p>
          {i.allergens && <p>Allergens: {i.allergens}</p>}
          <div className="flex gap-2">
            {!i.ready && t.status !== 'pending' && <button type="button" className="btn" onClick={() => act(t.id, 'item', { p_item: i.id })}>Item ready</button>}
            <button type="button" className="btn" onClick={() => act(t.id, 'soldout', { p_item: i.id })}>Mark sold out</button>
          </div>
        </div>)}
        <div className="flex flex-wrap gap-3 mt-3">
          {t.status === 'pending' && <button type="button" className="btn py-4" onClick={() => act(t.id, 'accept')}>Accept</button>}
          {t.status === 'accepted' && <button type="button" className="btn py-4" onClick={() => act(t.id, 'start')}>Start</button>}
          {t.status !== 'pending' && !station && <button type="button" className="btn py-4" onClick={() => act(t.id, 'ready')}>Order ready</button>}
        </div>
        {canTime && <form className="flex gap-3 items-end mt-3" onSubmit={e => { e.preventDefault(); act(t.id, 'time', { p_minutes: Number(new FormData(e.currentTarget).get('minutes')) }) }}>
          <label>Total minutes<input className="field" name="minutes" type="number" min={1} max={240} defaultValue={longest(t)} required /></label><button className="btn mb-3">Set time</button>
        </form>}
      </article>
    })}</div>
    {shown.length === 0 && <p>No open tickets.</p>}
  </div>
}
