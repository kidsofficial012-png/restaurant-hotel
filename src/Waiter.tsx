import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { db } from './lib'
import { money } from './menu'
import { beep, enableSound, useLive } from './live'
import OrderBuilder from './OrderBuilder'
type Table = { id: number; number: number; waiter_called: boolean; bill_requested: boolean }
type Order = { id: number; status: string; source: string; order_items: { name: string; detail: string; note: string; qty: number; unit_paisa: number }[] }
type Session = { table_id: number | null; label: string | null; guests: number; orders: Order[] }

export default function Waiter() {
  const qc = useQueryClient()
  const [picked, setPicked] = useState(0), [guests, setGuests] = useState(2), [reason, setReason] = useState(''), [msg, setMsg] = useState(''), [closing, setClosing] = useState(false)
  const q = useQuery({ queryKey: ['floor'], refetchInterval: 4000, queryFn: async () => {
    const [t, s, res] = await Promise.all([db.from('dining_tables').select('*').eq('active', true).order('number'),
      db.from('table_sessions').select('table_id,label,guests,orders(id,status,source,order_items(name,detail,note,qty,unit_paisa))').is('closed_at', null),
      db.from('reservations').select('table_id').eq('status', 'booked').gte('starts_at', new Date(Date.now() - 1800000).toISOString()).lte('starts_at', new Date(Date.now() + 7200000).toISOString())])
    if (res.error) throw res.error
    if (t.error) throw t.error
    if (s.error) throw s.error
    return { tables: t.data as Table[], sessions: s.data as unknown as Session[], reserved: (res.data as { table_id: number }[]).map(x => x.table_id) }
  }})
  useLive('floor', ['orders', 'dining_tables'])
  const seen = useRef<number[] | null>(null)
  useEffect(() => {
    const data = q.data
    if (!data) return
    const ready = data.sessions.flatMap(s => s.orders.filter(o => o.status === 'ready').map(o => ({ id: o.id, table: s.label ?? data.tables.find(t => t.id === s.table_id)?.number })))
    const added = seen.current ? ready.filter(r => !seen.current!.includes(r.id)) : []
    if (added.length) { beep(); setMsg(`Order ready for ${added.map(r => r.table).join(', ')}.`) }
    seen.current = ready.map(r => r.id)
  }, [q.data])
  if (q.isPending) return <p>Loading tables…</p>
  if (!q.data) return <p role="alert">Could not load tables: {q.error?.message}</p>
  const { tables, sessions, reserved } = q.data, table = tables.find(t => t.id === picked), session = sessions.find(s => s.table_id === picked)
  const state = (t: Table) => {
    const s = sessions.find(x => x.table_id === t.id)
    return t.bill_requested ? 'Bill requested' : t.waiter_called ? 'Calling waiter' : s?.orders.some(o => o.status === 'ready') ? 'Order ready' : s ? 'Occupied' : reserved.includes(t.id) ? 'Reserved' : 'Free'
  }
  async function rpc(name: string, args: object) {
    const { error } = await db.rpc(name, args)
    setMsg(error ? `Not done: ${error.message}` : 'Done.'); setClosing(false)
    qc.invalidateQueries({ queryKey: ['floor'] })
  }
  const total = session?.orders.filter(o => o.status !== 'cancelled').flatMap(o => o.order_items).reduce((n, i) => n + i.qty * i.unit_paisa, 0) ?? 0
  return <div className="card">
    <h2>Tables</h2>
    <button type="button" className="btn mb-3" onClick={enableSound}>Turn on sound</button>
    {q.error && <p role="alert">Connection lost. This list may be old.</p>}
    {tables.length === 0 && <p>No tables yet. The owner or manager can add them.</p>}
    <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 mb-4">
      {tables.map(t => <button type="button" key={t.id} className="btn py-4" aria-pressed={t.id === picked} style={{ borderWidth: t.id === picked ? 3 : 1 }} onClick={() => { setPicked(t.id); setMsg(''); setClosing(false) }}>Table {t.number}<br />{state(t)}</button>)}
    </div>
    <p role="status">{msg}</p>
    {sessions.filter(s => s.label).flatMap(s => s.orders.filter(o => o.status === 'ready').map(o => <p key={o.id} className="card mb-2">{s.label}, order {o.id} is ready <button type="button" className="btn" onClick={() => rpc('set_order_status', { p_order: o.id, p_status: 'served' })}>Mark served</button></p>))}
    {table && <div key={table.id}>
      <h2>Table {table.number}{session && `, ${session.guests} guests, ${money(total)}`}</h2>
      {table.waiter_called && <button type="button" className="btn" onClick={() => rpc('table_action', { p_table: table.id, p_action: 'ack' })}>I am attending</button>}
      {session ? <>
        <input className="field" aria-label="Cancel reason" placeholder="Reason, needed to cancel" value={reason} onChange={e => setReason(e.target.value)} />
        {session.orders.map(o => <div key={o.id} className="card mb-2">
          <p>Order {o.id}: {o.status}{o.source === 'qr' && ', from QR'}</p>
          {o.order_items.map((i, n) => <p key={n}>{i.qty} × {i.name} {[i.detail, i.note].filter(Boolean).join(', ')}</p>)}
          {!['served', 'cancelled'].includes(o.status) && <div className="flex gap-3">
            {o.status === 'ready' && <button type="button" className="btn" onClick={() => rpc('set_order_status', { p_order: o.id, p_status: 'served' })}>Mark served</button>}
            <button type="button" className="btn" onClick={() => rpc('set_order_status', { p_order: o.id, p_status: 'cancelled', p_reason: reason })}>Cancel order</button>
          </div>}
        </div>)}
        <div className="flex flex-wrap gap-3 my-3">
          <button type="button" className="btn" onClick={() => rpc('table_action', { p_table: table.id, p_action: 'bill' })}>Request bill</button>
          <select className="btn" aria-label="Move or merge to table" value="" onChange={e => rpc('table_action', { p_table: table.id, p_action: 'move', p_target: Number(e.target.value) })}>
            <option value="" disabled>Move or merge to…</option>{tables.filter(t => t.id !== table.id).map(t => <option key={t.id} value={t.id}>Table {t.number}</option>)}
          </select>
          <button type="button" className="btn" onClick={() => closing ? rpc('table_action', { p_table: table.id, p_action: 'close' }) : setClosing(true)}>{closing ? 'Yes, close it' : 'Close empty table'}</button>
        </div>
      </> : <label>Guests<input className="field" type="number" min={1} max={100} value={guests} onChange={e => setGuests(Number(e.target.value))} /></label>}
      <OrderBuilder draftKey={`draft-table-${table.id}`} args={{ p_table: table.id, p_guests: guests }} onSent={() => qc.invalidateQueries({ queryKey: ['floor'] })} />
    </div>}
  </div>
}
