import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { db, place } from './lib'
import { money } from './menu'
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' })
const back = (days: number) => new Date(Date.parse(today()) - days * 86400000).toISOString().slice(0, 10)
const start = (d: string) => `${d}T00:00:00+05:00`, end = (d: string) => `${d}T23:59:59.999+05:00`
const when = (d: string) => new Date(d).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })

function useRange() {
  const [from, setFrom] = useState(today()), [to, setTo] = useState(today())
  const set = (f: string) => { setFrom(f); setTo(today()) }
  const picker = <div className="flex flex-wrap gap-2 items-center mb-4">
    <button type="button" className="btn" onClick={() => set(today())}>Today</button>
    <button type="button" className="btn" onClick={() => set(back(6))}>Last 7 days</button>
    <button type="button" className="btn" onClick={() => set(today().slice(0, 8) + '01')}>This month</button>
    <input className="btn" type="date" aria-label="From" value={from} onChange={e => e.target.value && setFrom(e.target.value)} />
    <input className="btn" type="date" aria-label="To" value={to} onChange={e => e.target.value && setTo(e.target.value)} />
  </div>
  return { from, to, picker }
}
function download(name: string, rows: (string | number)[][]) {
  const cell = (v: string | number) => `"${String(typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }))
  a.download = name; a.click(); URL.revokeObjectURL(a.href)
}
type Row = { label: string | number; value: number; qty?: number }
type Report = Record<'bills' | 'sales' | 'discount' | 'tax' | 'refunds' | 'expenses' | 'orders' | 'occupied' | 'late_now' | 'late_orders', number> & { prep_minutes: number | null } & Record<'by_day' | 'by_hour' | 'items' | 'categories' | 'methods' | 'staff', Row[]>

function Bars({ title, rows, format = money }: { title: string; rows: Row[]; format?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map(r => r.value))
  return <div className="card"><h2>{title}</h2>{rows.length === 0 ? <p>No data for these dates.</p> : rows.map(r => <div key={r.label} className="mb-2">
    <p className="text-sm">{r.label}: {r.qty !== undefined && `${r.qty} sold, `}{format(r.value)}</p>
    <div style={{ width: `${r.value / max * 100}%`, height: 8, background: 'var(--gold)' }} />
  </div>)}</div>
}

export function Overview() {
  const { from, to, picker } = useRange()
  const [printing, setPrinting] = useState(false)
  const q = useQuery({ queryKey: ['report', from, to], refetchInterval: 15000, queryFn: async () => {
    const { data, error } = await db.rpc('sales_report', { p_from: from, p_to: to })
    if (error) throw error
    return data as Report
  }})
  useEffect(() => {
    if (!printing) return
    const done = () => setPrinting(false)
    window.addEventListener('afterprint', done); window.print()
    return () => window.removeEventListener('afterprint', done)
  }, [printing])
  if (!q.data) return <>{picker}<p>{q.error ? `Could not load the report: ${q.error.message}` : 'Loading report…'}</p></>
  const r = q.data
  const summary: [string, string | number][] = [['Sales', money(r.sales)], ['Paid bills', r.bills], ['Average bill', money(r.bills ? Math.round(r.sales / r.bills) : 0)], ['Orders', r.orders], ['Discounts', money(r.discount)], ['Tax collected', money(r.tax)], ['Refunds', money(r.refunds)], ['Expenses', money(r.expenses)], ['Profit after tax, refunds and expenses', money(r.sales - r.tax - r.refunds - r.expenses)], ['Average preparation minutes', r.prep_minutes ?? 'No data'], ['Orders finished late', r.late_orders], ['Occupied tables now', r.occupied], ['Late orders now', r.late_now]]
  const sold = r.items.filter(i => i.qty)
  const lists: [string, Row[]][] = [['Sales by day', r.by_day], ['Items', r.items], ['Categories', r.categories], ['Payment methods', r.methods], ['Sales by staff', r.staff]]
  return <>
    {picker}
    {q.error && <p role="alert">Connection lost. These figures may be old.</p>}
    <div className="flex gap-3 mb-4">
      <button type="button" className="btn" onClick={() => download(`report-${from}-${to}.csv`, [...summary, ...lists.flatMap(([title, rows]) => [[title], ...rows.map(x => [String(x.label), x.value / 100, x.qty ?? ''])])])}>Export CSV</button>
      <button type="button" className="btn" onClick={() => setPrinting(true)}>Print or save PDF</button>
    </div>
    <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 mb-4">{summary.map(([l, v]) => <div key={l} className="card"><p className="text-sm">{l}</p><p className="text-xl">{v}</p></div>)}</div>
    <div className="grid gap-4 sm:grid-cols-2">
      <Bars title="Sales by day" rows={r.by_day} />
      <Bars title="Peak hours (orders)" rows={r.by_hour.map(x => ({ ...x, label: `${x.label}:00` }))} format={v => `${v}`} />
      <Bars title="Best sellers" rows={sold.slice(0, 5)} />
      <Bars title="Worst sellers" rows={r.items.slice(-5).reverse()} />
      <Bars title="Categories" rows={r.categories} />
      <Bars title="Payment methods" rows={r.methods} />
      <Bars title="Sales by staff" rows={r.staff} />
    </div>
    {printing && createPortal(<div id="receipt"><h3>Report, {from} to {to}</h3>{summary.map(([l, v]) => <p key={l}>{l}: {v}</p>)}{lists.map(([title, rows]) => <div key={title}><h3>{title}</h3>{rows.map(x => <p key={x.label}>{x.label}: {x.qty !== undefined && `${x.qty} sold, `}{money(x.value)}</p>)}</div>)}</div>, document.body)}
  </>
}

type Order = { id: number; status: string; source: string; created_at: string; cancel_reason: string | null; order_items: { id: number; name: string; qty: number; unit_paisa: number }[]; table_sessions: { label: string | null; dining_tables: { number: number } | null } }
type Bill = { id: number; total_paisa: number; paid_at: string | null; refunds: { amount_paisa: number }[]; payments: { id: number; method: string; amount_paisa: number }[]; table_sessions: { label: string | null; dining_tables: { number: number } | null } }

export function History() {
  const { from, to, picker } = useRange(), qc = useQueryClient()
  const [search, setSearch] = useState(''), [status, setStatus] = useState(''), [reason, setReason] = useState(''), [msg, setMsg] = useState('')
  const q = useQuery({ queryKey: ['history', from, to], refetchInterval: 15000, queryFn: async () => {
    const [o, b] = await Promise.all([
      db.from('orders').select('id,status,source,created_at,cancel_reason,order_items(id,name,qty,unit_paisa),table_sessions(label,dining_tables(number))').gte('created_at', start(from)).lte('created_at', end(to)).order('id', { ascending: false }).limit(200),
      db.from('bills').select('id,total_paisa,paid_at,refunds(amount_paisa),payments(id,method,amount_paisa),table_sessions(label,dining_tables(number))').gte('created_at', start(from)).lte('created_at', end(to)).order('id', { ascending: false }).limit(200)])
    if (o.error || b.error) throw o.error || b.error
    return { orders: o.data as unknown as Order[], bills: b.data as unknown as Bill[] }
  }})
  async function rpc(name: string, args: object) {
    const { error } = await db.rpc(name, args)
    setMsg(error ? `Not done: ${error.message}` : 'Done.'); qc.invalidateQueries({ queryKey: ['history'] })
  }
  async function refund(e: FormEvent<HTMLFormElement>, id: number) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    await rpc('refund', { p_bill: id, p_amount: Math.round(Number(f.get('amount')) * 100), p_method: f.get('method'), p_reason: reason })
  }
  const shown = q.data?.orders.filter(o => (!status || o.status === status) && `order ${o.id} ${place(o.table_sessions)} ${o.order_items.map(i => i.name).join(' ')}`.toLowerCase().includes(search.toLowerCase())) ?? []
  return <div className="card">
    {picker}
    <input className="field" aria-label="Search orders" placeholder="Search order, table or dish" value={search} onChange={e => setSearch(e.target.value)} />
    <select className="btn mb-3" aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option>{['pending', 'accepted', 'preparing', 'ready', 'served', 'cancelled'].map(s => <option key={s}>{s}</option>)}</select>
    <input className="field" aria-label="Reason for changes" placeholder="Reason, needed for any change or refund" value={reason} onChange={e => setReason(e.target.value)} />
    <p role="status">{q.error ? `Could not load history: ${q.error.message}` : msg}</p>
    <h2>Orders (latest 200)</h2>
    {shown.map(o => <details key={o.id} className="card mb-2"><summary>Order {o.id}, {place(o.table_sessions)}, {o.status}, {when(o.created_at)}</summary>
      {o.cancel_reason && <p>Cancelled: {o.cancel_reason}</p>}
      {o.order_items.map(i => <form key={`${i.id}-${i.qty}`} className="flex flex-wrap gap-2 items-center py-1" onSubmit={e => { e.preventDefault(); rpc('edit_item', { p_item: i.id, p_qty: Number(new FormData(e.currentTarget).get('qty')), p_reason: reason }) }}>
        <span className="me-auto">{i.name}, {money(i.unit_paisa)} each</span>
        <input className="btn w-24" name="qty" type="number" min={0} max={50} defaultValue={i.qty} aria-label={`Quantity of ${i.name}`} />
        <button className="btn" disabled={o.status === 'cancelled'}>Save quantity</button>
      </form>)}
      {!['served', 'cancelled'].includes(o.status) && <button type="button" className="btn" onClick={() => rpc('set_order_status', { p_order: o.id, p_status: 'cancelled', p_reason: reason })}>Cancel order</button>}
    </details>)}
    {q.data && shown.length === 0 && <p>No orders match.</p>}
    <h2 className="mt-4">Bills</h2>
    {q.data?.bills.map(b => {
      const left = b.total_paisa - b.refunds.reduce((n, x) => n + x.amount_paisa, 0)
      return <div key={b.id} className="card mb-2">
        <p>Bill {b.id}, {place(b.table_sessions)}, {money(b.total_paisa)}, {b.paid_at ? 'paid' : 'not fully paid'}{b.paid_at && left < b.total_paisa && `, refunded ${money(b.total_paisa - left)}`}</p>
        {!b.paid_at && b.payments.map(p => <p key={p.id}>{p.method} {money(p.amount_paisa)} <button type="button" className="btn" onClick={() => rpc('void_payment', { p_payment: p.id, p_reason: reason })}>Remove payment</button></p>)}
        {b.paid_at && left > 0 && <form className="flex flex-wrap gap-2" onSubmit={e => refund(e, b.id)}>
          <input className="btn w-32" name="amount" type="number" min={0.01} step={0.01} max={left / 100} placeholder="Rs" aria-label="Refund amount" required />
          <select className="btn" name="method" aria-label="Refund method">{['cash', 'card', 'jazzcash', 'easypaisa'].map(m => <option key={m}>{m}</option>)}</select>
          <button className="btn">Record refund</button>
        </form>}
      </div>
    })}
  </div>
}

export function Expenses() {
  const { from, to, picker } = useRange(), qc = useQueryClient()
  const [msg, setMsg] = useState(''), [confirm, setConfirm] = useState(0)
  const q = useQuery({ queryKey: ['expenses', from, to], queryFn: async () => {
    const { data, error } = await db.from('expenses').select('*').gte('spent_on', from).lte('spent_on', to).order('spent_on', { ascending: false })
    if (error) throw error
    return data as { id: number; spent_on: string; category: string; note: string; amount_paisa: number }[]
  }})
  function done(error: { message: string } | null) { setMsg(error ? `Not saved: ${error.message}` : 'Saved.'); setConfirm(0); qc.invalidateQueries({ queryKey: ['expenses'] }); qc.invalidateQueries({ queryKey: ['report'] }) }
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    const { error } = await db.from('expenses').insert({ spent_on: f.get('date'), category: f.get('category'), note: f.get('note'), amount_paisa: Math.round(Number(f.get('amount')) * 100) })
    if (!error) form.reset()
    done(error)
  }
  return <div className="card">
    <h2>Expenses</h2>
    <form onSubmit={add}>
      <label>Date<input className="field" name="date" type="date" defaultValue={today()} required /></label>
      <label>Category<input className="field" name="category" minLength={2} placeholder="Vegetables, salary, electricity" required /></label>
      <label>Note<input className="field" name="note" /></label>
      <label>Amount (Rs)<input className="field" name="amount" type="number" min={0.01} step={0.01} required /></label>
      <button className="btn">Add expense</button>
    </form>
    <p role="status">{q.error ? `Could not load expenses: ${q.error.message}` : msg}</p>
    {picker}
    {q.data?.map(x => <div key={x.id} className="flex flex-wrap gap-2 items-center py-1"><span className="me-auto">{x.spent_on}, {x.category} {x.note}, {money(x.amount_paisa)}</span>
      <button type="button" className="btn" onClick={async () => confirm === x.id ? done((await db.from('expenses').delete().eq('id', x.id).select().single()).error) : setConfirm(x.id)}>{confirm === x.id ? 'Yes, delete' : 'Delete'}</button></div>)}
  </div>
}

export function Audit() {
  const [search, setSearch] = useState('')
  const q = useQuery({ queryKey: ['audit'], refetchInterval: 15000, queryFn: async () => {
    const [a, p] = await Promise.all([db.from('audit_log').select('*').order('id', { ascending: false }).limit(200), db.from('profiles').select('id,full_name')])
    if (a.error || p.error) throw a.error || p.error
    const names = new Map(p.data.map(x => [x.id, x.full_name]))
    return a.data.map(x => {
      const old = x.detail?.old ?? {}, now = x.detail?.new ?? {}
      const changes = Object.keys({ ...old, ...now }).filter(k => JSON.stringify(old[k]) !== JSON.stringify(now[k])).map(k => `${k}: ${JSON.stringify(old[k]) ?? ''} → ${JSON.stringify(now[k]) ?? ''}`).join('; ')
      return { id: x.id as number, text: `${when(x.at)}, ${names.get(x.user_id) ?? 'system'}: ${x.action} ${x.entity} ${x.entity_id ?? ''}. ${x.reason ?? ''} ${changes}` }
    })
  }})
  return <div className="card">
    <h2>Audit log (latest 200)</h2>
    <input className="field" aria-label="Search the log" placeholder="Search the log" value={search} onChange={e => setSearch(e.target.value)} />
    {q.error && <p role="alert">Could not load the log: {q.error.message}</p>}
    {q.data?.filter(x => x.text.toLowerCase().includes(search.toLowerCase())).map(x => <p key={x.id} className="text-sm py-1 break-words">{x.text}</p>)}
  </div>
}
