import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { db, place, useSettings } from './lib'
import { money } from './menu'
type Item = { id: number; name: string; detail: string; qty: number; unit_paisa: number }
type Session = { id: number; booking_id: number | null; label: string | null; dining_tables: { number: number } | null; orders: { status: string; order_items: Item[] }[] }
type Bill = { id: number; session_id: number; subtotal_paisa: number; discount_paisa: number; service_paisa: number; tax_paisa: number; room_paisa: number; total_paisa: number; paid_at: string | null; payments: { method: string; amount_paisa: number }[]; table_sessions: Session }
type Rpc = (name: string, args: object) => Promise<boolean>
const fields = 'id,booking_id,label,dining_tables(number),orders(status,order_items(id,name,detail,qty,unit_paisa))'
const paisa = (v: string) => Math.round(Number(v) * 100)
const items = (s: Session) => s.orders.filter(o => o.status !== 'cancelled').flatMap(o => o.order_items)
const paidOf = (b: Bill) => b.payments.reduce((n, p) => n + p.amount_paisa, 0)
const totals = (b: Bill) => [['Subtotal', b.subtotal_paisa], ['Discount', -b.discount_paisa], ['Service charge', b.service_paisa], ['Tax', b.tax_paisa], ['Room charge', b.room_paisa], ['Total', b.total_paisa]] as const

function Pay({ bill, rpc }: { bill: Bill; rpc: Rpc }) {
  const left = bill.total_paisa - paidOf(bill)
  const [amount, setAmount] = useState(''), [method, setMethod] = useState('cash'), [ref, setRef] = useState(''), [people, setPeople] = useState(2), [chosen, setChosen] = useState<number[]>([])
  const value = amount ? paisa(amount) : left
  const client = useMemo(() => crypto.randomUUID(), [bill.payments.length, value, method, ref])
  const fill = (p: number) => setAmount((Math.min(p, left) / 100).toFixed(2))
  async function pay() {
    const applied = method === 'cash' ? Math.min(value, left) : value
    if (await rpc('pay_bill', { p_client: client, p_bill: bill.id, p_method: method, p_amount: applied, p_reference: ref })) { setAmount(''); setRef(''); setChosen([]) }
  }
  return <>
    <p>Left to pay: {money(left)}</p>
    <div className="flex gap-2 items-end">
      <label>People<input className="field" type="number" min={2} max={50} value={people} onChange={e => setPeople(Number(e.target.value))} /></label>
      <button type="button" className="btn mb-3" onClick={() => fill(Math.ceil(bill.total_paisa / Math.max(2, people)))}>Split equally</button>
    </div>
    <details className="mb-3"><summary>Split by item</summary>
      {items(bill.table_sessions).map(i => <label key={i.id} className="block"><input type="checkbox" checked={chosen.includes(i.id)} onChange={() => {
        const next = chosen.includes(i.id) ? chosen.filter(x => x !== i.id) : [...chosen, i.id]
        setChosen(next)
        const share = items(bill.table_sessions).filter(x => next.includes(x.id)).reduce((n, x) => n + x.qty * x.unit_paisa, 0)
        fill(Math.round(share / bill.subtotal_paisa * bill.total_paisa))
      }} /> {i.qty} × {i.name}</label>)}
    </details>
    <label>Method<select className="field" value={method} onChange={e => setMethod(e.target.value)}><option value="cash">Cash</option><option value="card">Card</option><option value="jazzcash">JazzCash</option><option value="easypaisa">Easypaisa</option></select></label>
    <label>{method === 'cash' ? 'Cash received (Rs)' : 'Amount (Rs)'}<input className="field" type="number" min={0.01} step={0.01} value={amount} placeholder={(left / 100).toFixed(2)} onChange={e => setAmount(e.target.value)} /></label>
    {method === 'cash' && value > left && <p>Change to return: {money(value - left)}</p>}
    {method !== 'cash' && <label>{method === 'card' ? 'Approval code, never the card number' : 'Transaction reference, check it on your phone first'}<input className="field" value={ref} onChange={e => setRef(e.target.value)} /></label>}
    <button type="button" className="btn" onClick={pay}>Record payment</button>
  </>
}

export default function Billing({ manager = false }: { manager?: boolean }) {
  const qc = useQueryClient(), settings = useSettings()
  const [msg, setMsg] = useState(''), [cash, setCash] = useState(''), [off, setOff] = useState<Record<number, { amount: string; reason: string }>>({})
  const [date, setDate] = useState(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' })), [print, setPrint] = useState<{ bill: Bill; paper: '80mm' | 'A4' } | null>(null)
  const q = useQuery({ queryKey: ['billing', date], refetchInterval: 5000, queryFn: async () => {
    const uid = (await db.auth.getSession()).data.session!.user.id
    const [shift, open, bills, report] = await Promise.all([
      db.from('shifts').select('opening_paisa').eq('cashier_id', uid).is('closed_at', null).maybeSingle(),
      db.from('table_sessions').select(fields).is('closed_at', null),
      db.from('bills').select(`*,payments(method,amount_paisa),table_sessions(${fields})`).order('paid_at', { ascending: false, nullsFirst: true }).limit(50),
      db.rpc('day_report', { p_date: date })])
    const error = shift.error || open.error || bills.error || report.error
    if (error) throw error
    return { shift: shift.data, open: open.data as unknown as Session[], bills: bills.data as unknown as Bill[], report: report.data as Record<string, number> & { collected: Record<string, number> } }
  }})
  useEffect(() => {
    if (!print) return
    const done = () => setPrint(null)
    window.addEventListener('afterprint', done); window.print()
    return () => window.removeEventListener('afterprint', done)
  }, [print])
  const rpc: Rpc = async (name, args) => {
    const { data, error } = await db.rpc(name, args)
    setMsg(error ? `Not done: ${error.message}` : name === 'close_shift' ? `Shift closed. Expected ${money(data.expected)}, difference ${money(data.difference)}.` : 'Done.')
    qc.invalidateQueries({ queryKey: ['billing'] })
    return !error
  }
  if (q.isPending) return <p>Loading billing…</p>
  if (!q.data) return <p role="alert">Could not load billing: {q.error?.message}</p>
  const { shift, open, bills, report } = q.data
  const printers = (bill: Bill) => (['80mm', 'A4'] as const).map(paper => <button type="button" key={paper} className="btn" onClick={() => setPrint({ bill, paper })}>Print {paper}</button>)
  return <div className="card">
    <h2>Billing</h2>
    {q.error && <p role="alert">Connection lost. These figures may be old.</p>}
    <p role="status">{msg}</p>
    <form className="flex gap-3 items-end" onSubmit={async e => { e.preventDefault(); if (await rpc(shift ? 'close_shift' : 'open_shift', shift ? { p_counted: paisa(cash) } : { p_opening: paisa(cash) })) setCash('') }}>
      <label>{shift ? `Counted cash (Rs), opened with ${money(shift.opening_paisa)}` : 'Opening cash (Rs)'}<input className="field" type="number" min={0} step={0.01} value={cash} onChange={e => setCash(e.target.value)} required /></label>
      <button className="btn mb-3">{shift ? 'Close shift' : 'Open shift'}</button>
    </form>
    {open.map(s => {
      const bill = bills.find(b => b.session_id === s.id), d = off[s.id] ?? { amount: '', reason: '' }
      return <div key={s.id} className="card mb-3">
        <h2>{place(s)}</h2>
        {items(s).map(i => <p key={i.id}>{i.qty} × {i.name} {i.detail}, {money(i.qty * i.unit_paisa)}</p>)}
        {bill ? <>
          {totals(bill).map(([l, v]) => <p key={l}>{l}: {money(v)}</p>)}
          {bill.payments.length === 0 && <form className="flex flex-wrap gap-2 mb-3" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); rpc('apply_reward', { p_bill: bill.id, p_phone: f.get('phone'), p_coupon: f.get('coupon'), p_points: Number(f.get('points')) }) }}>
            <input className="btn" name="phone" type="tel" placeholder="Customer phone" aria-label="Customer phone" />
            <input className="btn" name="coupon" placeholder="Coupon code" aria-label="Coupon code" />
            <input className="btn w-28" name="points" type="number" min={0} placeholder="Points" aria-label="Points to use" />
            <button className="btn">Apply reward</button>
          </form>}
          <Pay bill={bill} rpc={rpc} />
          <div className="flex flex-wrap gap-3 mt-3">{printers(bill)}{manager && bill.payments.length === 0 && <button type="button" className="btn" onClick={() => rpc('void_bill', { p_bill: bill.id })}>Void bill</button>}</div>
        </> : s.booking_id ? <button type="button" className="btn" onClick={() => rpc('create_room_bill', { p_booking: s.booking_id })}>Make checkout bill</button> : <>
          <label>Discount (Rs)<input className="field" type="number" min={0} value={d.amount} onChange={e => setOff({ ...off, [s.id]: { ...d, amount: e.target.value } })} /></label>
          <label>Discount reason<input className="field" value={d.reason} onChange={e => setOff({ ...off, [s.id]: { ...d, reason: e.target.value } })} /></label>
          <button type="button" className="btn" onClick={() => rpc('create_bill', { p_session: s.id, p_discount: paisa(d.amount), p_reason: d.reason })}>Make bill</button>
        </>}
      </div>
    })}
    {open.length === 0 && <p>No open tables.</p>}
    <h2>Recent paid bills</h2>
    {bills.filter(b => b.paid_at).map(b => <div key={b.id} className="flex flex-wrap gap-3 items-center py-1"><span className="me-auto">Bill {b.id}, {place(b.table_sessions)}, {money(b.total_paisa)}</span>{printers(b)}</div>)}
    <h2 className="mt-4">Day report</h2>
    <input className="field" aria-label="Report date" type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} />
    <p>Paid bills: {report.bills}</p>
    {(['room', 'subtotal', 'discount', 'service', 'tax', 'total', 'refunds'] as const).map(k => <p key={k} className="capitalize">{k}: {money(report[k])}</p>)}
    {Object.entries(report.collected).map(([k, v]) => <p key={k} className="capitalize">Collected by {k}: {money(v)}</p>)}
    {print && settings.data && createPortal(<div id="receipt">
      <style>{`@page { size: ${print.paper === 'A4' ? 'A4' : '80mm 297mm'}; margin: ${print.paper === 'A4' ? '18mm' : '4mm'} }`}</style>
      {settings.data.logo_url && <img src={settings.data.logo_url} alt="" style={{ maxHeight: 60 }} />}<h3>{settings.data.restaurant_name}</h3><p>{settings.data.address}</p><p>{settings.data.phone}</p>
      <p>{print.paper === 'A4' ? 'Invoice' : 'Receipt'} {print.bill.id}, {place(print.bill.table_sessions)}</p>
      <p>{new Date(print.bill.paid_at ?? Date.now()).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}{!print.bill.paid_at && ', NOT PAID'}</p><hr />
      {items(print.bill.table_sessions).map(i => <p key={i.id}>{i.qty} × {i.name} {i.detail}: {money(i.qty * i.unit_paisa)}</p>)}<hr />
      {totals(print.bill).map(([l, v]) => <p key={l}>{l}: {money(v)}</p>)}
      {print.bill.payments.map((p, n) => <p key={n}>Paid by {p.method}: {money(p.amount_paisa)}</p>)}
      <p>{settings.data.receipt_footer}</p>
    </div>, document.body)}
  </div>
}
