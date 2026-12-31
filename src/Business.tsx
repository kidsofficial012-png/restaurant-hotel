import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Crud from './Crud'
import { db } from './lib'
import { money, useMenu } from './menu'
type Ingredient = { id: number; name: string; unit: string; stock: number; low_at: number; expires_on: string | null }
type Recipe = { id: number; ingredient_id: number; qty: number }
type Event = { id: number; name: string; phone: string; event_date: string; guests: number; details: string; status: string; quote_paisa: number; event_payments: { amount_paisa: number }[] }
const when = (d: string) => new Date(d).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })
const paisa = (v: FormDataEntryValue | null) => Math.round(Number(v) * 100)
async function load<T>(query: PromiseLike<{ data: unknown; error: unknown }>) {
  const { data, error } = await query
  if (error) throw error
  return data as T
}

export function Inventory() {
  const qc = useQueryClient(), menu = useMenu()
  const [msg, setMsg] = useState(''), [dish, setDish] = useState(0)
  const q = useQuery({ queryKey: ['stock'], refetchInterval: 10000, queryFn: async () => ({
    items: await load<Ingredient[]>(db.from('ingredients').select('*').order('name')),
    suppliers: await load<{ id: number; name: string }[]>(db.from('suppliers').select('id,name').order('name')),
    moves: await load<{ id: number; change: number; kind: string; note: string; at: string; ingredients: { name: string } }[]>(db.from('stock_moves').select('*,ingredients(name)').order('id', { ascending: false }).limit(30)) }) })
  const recipe = useQuery({ queryKey: ['recipe', dish], queryFn: () => load<Recipe[]>(db.from('recipes').select('*').eq('dish_id', dish)) })
  const done = (error: { message: string } | null) => { setMsg(error ? `Not saved: ${error.message}` : 'Saved.'); qc.invalidateQueries({ queryKey: ['stock'] }); qc.invalidateQueries({ queryKey: ['recipe'] }) }
  async function move(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    const { error } = await db.rpc('stock_action', { p_ingredient: Number(f.get('item')), p_kind: f.get('kind'), p_qty: Number(f.get('qty')), p_note: f.get('note'), p_cost: paisa(f.get('cost')), p_supplier: Number(f.get('supplier')) || null, p_expires: f.get('expires') || null })
    if (!error) form.reset()
    done(error)
  }
  async function addLine(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    done((await db.from('recipes').insert({ dish_id: dish, ingredient_id: Number(f.get('item')), qty: Number(f.get('qty')) })).error)
  }
  const items = q.data?.items ?? [], soon = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  const options = items.map(i => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)
  return <div className="grid gap-6">
    <div className="card">
      <h2>Stock</h2>
      <p role="status">{q.error ? `Could not load stock: ${q.error.message}` : msg}</p>
      {items.filter(i => i.stock <= i.low_at).map(i => <p key={i.id} role="alert">Low stock: {i.name}, {i.stock} {i.unit}</p>)}
      {items.filter(i => i.expires_on && i.expires_on <= soon).map(i => <p key={i.id} role="alert">Expiry: {i.name}, {i.expires_on}</p>)}
      {items.map(i => <p key={i.id}>{i.name}: {i.stock} {i.unit}</p>)}
      <form onSubmit={move} className="mt-3">
        <select className="field" name="item" aria-label="Ingredient" required>{options}</select>
        <select className="field" name="kind" aria-label="Action"><option value="purchase">Purchase</option><option value="waste">Waste</option><option value="count">Stock count (actual quantity)</option></select>
        <label>Quantity<input className="field" name="qty" type="number" min={0} step="0.001" required /></label>
        <label>Total cost (Rs, purchase only)<input className="field" name="cost" type="number" min={0} step="0.01" /></label>
        <select className="field" name="supplier" aria-label="Supplier"><option value="">No supplier</option>{q.data?.suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <label>Expiry date (purchase only)<input className="field" name="expires" type="date" /></label>
        <label>Note<input className="field" name="note" /></label>
        <button className="btn">Record</button>
      </form>
      <details className="mt-3"><summary>Recent stock movements</summary>{q.data?.moves.map(m => <p key={m.id} className="text-sm">{when(m.at)}, {m.ingredients.name} {m.change}, {m.kind} {m.note}</p>)}</details>
    </div>
    <Crud table="ingredients" title="Ingredients" fields={[['name', 'Name'], ['unit', 'Unit'], ['low_at', 'Alert when at or below', 'number'], ['expires_on', 'Expiry date', 'date']]} line={r => `${r.name} (${r.unit})`} />
    <Crud table="suppliers" title="Suppliers" fields={[['name', 'Name'], ['phone', 'Phone']]} line={r => `${r.name} ${r.phone}`} />
    <div className="card">
      <h2>Recipes</h2>
      <select className="field" aria-label="Dish" value={dish} onChange={e => setDish(Number(e.target.value))}><option value={0}>Choose a dish</option>{menu.data?.dishes.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
      {dish > 0 && <>
        {recipe.data?.map(r => <p key={r.id}>{items.find(i => i.id === r.ingredient_id)?.name}: {r.qty} <button type="button" className="btn" onClick={async () => done((await db.from('recipes').delete().eq('id', r.id).select().single()).error)}>Remove</button></p>)}
        <form onSubmit={addLine} className="flex flex-wrap gap-2 mt-2"><select className="btn" name="item" aria-label="Ingredient" required>{options}</select><input className="btn" name="qty" type="number" min={0.001} step="0.001" placeholder="Quantity per dish" aria-label="Quantity per dish" required /><button className="btn">Add to recipe</button></form>
      </>}
    </div>
  </div>
}

export function Customers({ manager = false }: { manager?: boolean }) {
  const q = useQuery({ queryKey: ['feedback', manager], queryFn: () => manager ? load<{ id: number; rating: number; comment: string; created_at: string }[]>(db.from('feedback').select('*').order('id', { ascending: false }).limit(50)) : Promise.resolve([]) })
  return <div className="grid gap-6">
    <Crud table="customers" title="Customers" fields={[['name', 'Name'], ['phone', 'Phone'], ['vip', 'VIP', 'checkbox'], ['preferences', 'Preferences'], ['allergies', 'Allergies'], ['birthday', 'Birthday', 'date'], ['anniversary', 'Anniversary', 'date']]} line={r => `${r.vip ? 'VIP, ' : ''}${r.name}, ${r.phone}, ${r.points} points`} />
    {manager && <>
      <Crud table="coupons" title="Coupons" fields={[['code', 'Code'], ['percent', 'Discount %', 'number'], ['expires_on', 'Last valid date', 'date'], ['uses_left', 'Uses left', 'number'], ['active', 'Active', 'checkbox']]} line={r => `${r.code}, ${r.percent}%, ${r.uses_left} left${r.active ? '' : ', off'}`} />
      <div className="card"><h2>Feedback</h2>{q.data?.map(f => <p key={f.id}>{f.rating}/5, {when(f.created_at)}: {f.comment}</p>)}{q.data?.length === 0 && <p>No feedback yet.</p>}</div>
    </>}
  </div>
}

export function Events() {
  const qc = useQueryClient(), [msg, setMsg] = useState('')
  const q = useQuery({ queryKey: ['events'], refetchInterval: 15000, queryFn: () => load<Event[]>(db.from('events').select('*,event_payments(amount_paisa)').order('event_date', { ascending: false })) })
  async function rpc(name: string, args: object) {
    const { error } = await db.rpc(name, args)
    setMsg(error ? `Not done: ${error.message}` : 'Done.'); qc.invalidateQueries({ queryKey: ['events'] })
  }
  return <div className="card">
    <h2>Banquets and private events</h2>
    <p role="status">{q.error ? `Could not load events: ${q.error.message}` : msg}</p>
    {q.data?.length === 0 && <p>No enquiries yet.</p>}
    {q.data?.map(e => {
      const paid = e.event_payments.reduce((n, p) => n + p.amount_paisa, 0)
      return <div key={`${e.id}-${e.quote_paisa}-${e.status}`} className="card mb-3">
        <p>{e.event_date}, {e.name}, {e.phone}, {e.guests} guests, {e.status}</p><p>{e.details}</p>
        <p>Quotation {money(e.quote_paisa)}, received {money(paid)}, balance {money(e.quote_paisa - paid)}</p>
        <form className="flex flex-wrap gap-2 mb-2" onSubmit={ev => { ev.preventDefault(); const f = new FormData(ev.currentTarget); rpc('event_update', { p_id: e.id, p_status: f.get('status'), p_quote: paisa(f.get('quote')) || null }) }}>
          <input className="btn" name="quote" type="number" min={0} step="0.01" aria-label="Quotation in rupees" placeholder="Quotation Rs" defaultValue={e.quote_paisa ? e.quote_paisa / 100 : ''} />
          <select className="btn" name="status" aria-label="Status" defaultValue={e.status === 'enquiry' ? 'quoted' : e.status}>{['quoted', 'confirmed', 'completed', 'cancelled'].map(s => <option key={s}>{s}</option>)}</select>
          <button className="btn">Save</button>
        </form>
        <form className="flex flex-wrap gap-2" onSubmit={ev => { ev.preventDefault(); const f = new FormData(ev.currentTarget); rpc('event_pay', { p_id: e.id, p_amount: paisa(f.get('amount')), p_method: f.get('method') }) }}>
          <input className="btn" name="amount" type="number" min={0.01} step="0.01" aria-label="Payment in rupees" placeholder="Advance or balance Rs" required />
          <select className="btn" name="method" aria-label="Method">{['cash', 'card', 'jazzcash', 'easypaisa', 'bank'].map(m => <option key={m}>{m}</option>)}</select>
          <button className="btn">Record payment</button>
        </form>
      </div>
    })}
  </div>
}

export function Attendance() {
  const q = useQuery({ queryKey: ['attendance'], refetchInterval: 15000, queryFn: () => load<{ id: number; clock_in: string; clock_out: string | null; profiles: { full_name: string } }[]>(db.from('attendance').select('*,profiles(full_name)').order('id', { ascending: false }).limit(100)) })
  return <div className="card"><h2>Attendance (latest 100)</h2>{q.error && <p role="alert">{q.error.message}</p>}{q.data?.map(a => <p key={a.id}>{a.profiles?.full_name}: {when(a.clock_in)} to {a.clock_out ? when(a.clock_out) : 'still on duty'}</p>)}</div>
}

export function ClockButton() {
  const [msg, setMsg] = useState('')
  return <span><button type="button" className="btn" onClick={async () => { const { data, error } = await db.rpc('clock'); setMsg(error ? error.message : `Clocked ${data}`) }}>Clock in or out</button> <span role="status">{msg}</span></span>
}

export function GuestLookup() {
  const [msg, setMsg] = useState('')
  return <form className="card flex flex-wrap gap-2" onSubmit={async e => {
    e.preventDefault()
    const { data, error } = await db.from('customers').select('name,vip,preferences,allergies').eq('phone', String(new FormData(e.currentTarget).get('phone')).trim()).maybeSingle()
    setMsg(error ? error.message : data ? `${data.vip ? 'VIP guest ' : ''}${data.name}. Preferences: ${data.preferences || 'none'}. Allergies: ${data.allergies || 'none recorded'}.` : 'No guest with this number.')
  }}><input className="btn" name="phone" type="tel" placeholder="Guest phone" aria-label="Guest phone" required /><button className="btn">Find guest</button><p role="status" className="w-full">{msg}</p></form>
}

export function AddStaff() {
  const [msg, setMsg] = useState('')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, body = Object.fromEntries(new FormData(form))
    setMsg('Working…')
    const { data, error } = await db.functions.invoke('create-staff', { body })
    if (!error) form.reset()
    setMsg(error ? (await error.context?.json?.().catch(() => null))?.message ?? error.message : data.message)
  }
  return <form onSubmit={submit} className="card">
    <h2>Add a staff account</h2>
    <label>Name<input className="field" name="name" required /></label>
    <label>Email<input className="field" name="email" type="email" required /></label>
    <label>Password<input className="field" name="password" type="password" minLength={8} autoComplete="new-password" required /></label>
    <select className="field" name="role" aria-label="Role">{['waiter', 'cook', 'cashier', 'receptionist', 'housekeeping', 'manager'].map(r => <option key={r}>{r}</option>)}</select>
    <button className="btn">Create account</button>
    <p role="status">{msg}</p>
  </form>
}

export function Contact() {
  const [msg, setMsg] = useState(''), [note, setNote] = useState('')
  const [eventId, setEventId] = useState(() => crypto.randomUUID()), [feedbackId, setFeedbackId] = useState(() => crypto.randomUUID())
  async function send(e: FormEvent<HTMLFormElement>, kind: 'event' | 'feedback') {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    const { error } = kind === 'event'
      ? await db.rpc('event_enquiry', { p_client: eventId, p_name: f.get('name'), p_phone: f.get('phone'), p_date: f.get('date'), p_guests: Number(f.get('guests')), p_details: f.get('details') })
      : await db.rpc('submit_feedback', { p_client: feedbackId, p_rating: Number(f.get('rating')), p_comment: f.get('comment') })
    ;(kind === 'event' ? setMsg : setNote)(error ? error.message : kind === 'event' ? 'Enquiry sent. We will call you.' : 'Thank you for your feedback.')
    if (!error) { form.reset(); (kind === 'event' ? setEventId : setFeedbackId)(crypto.randomUUID()) }
  }
  return <div className="grid gap-6 mt-6">
    <form className="card" onSubmit={e => send(e, 'event')}>
      <h2>Banquet or private event</h2>
      <label>Name<input className="field" name="name" required /></label><label>Phone<input className="field" name="phone" type="tel" required /></label>
      <label>Date<input className="field" name="date" type="date" required /></label><label>Guests<input className="field" name="guests" type="number" min={1} max={2000} required /></label>
      <label>Details<textarea className="field" name="details" maxLength={500} /></label>
      <button className="btn">Send enquiry</button><p role="status">{msg}</p>
    </form>
    <form className="card" onSubmit={e => send(e, 'feedback')}>
      <h2>Your feedback</h2>
      <select className="field" name="rating" aria-label="Rating">{[5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{n} stars</option>)}</select>
      <label>Comment<textarea className="field" name="comment" maxLength={500} /></label>
      <button className="btn">Send feedback</button><p role="status">{note}</p>
    </form>
  </div>
}
