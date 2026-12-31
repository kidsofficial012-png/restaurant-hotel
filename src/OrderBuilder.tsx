import { useEffect, useState, type FormEvent } from 'react'
import { db } from './lib'
import { dealActive, money, useMenu, type Dish } from './menu'
type Line = { dish_id: number; name: string; size: string; addons: string[]; qty: number; note: string; unit: number }
type Draft = { id: string; lines: Line[] }
const fresh = (lines: Line[] = []): Draft => ({ id: crypto.randomUUID(), lines })

export default function OrderBuilder({ draftKey, args, onSent }: { draftKey: string; args: { p_table?: number; p_token?: string; p_guests?: number; p_booking?: number }; onSent: (id: string) => void }) {
  const q = useMenu()
  const [draft, setDraft] = useState<Draft>(() => JSON.parse(localStorage.getItem(draftKey) || 'null') || fresh())
  const [search, setSearch] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => localStorage.setItem(draftKey, JSON.stringify(draft)), [draft, draftKey])
  function add(e: FormEvent<HTMLFormElement>, d: Dish) {
    e.preventDefault()
    const f = new FormData(e.currentTarget), size = String(f.get('size') ?? ''), addons = f.getAll('addon').map(String)
    const base = d.sizes.find(o => o.name === size)?.price_paisa ?? (dealActive(d) ? d.deal_paisa! : d.price_paisa)
    const unit = base + d.addons.filter(o => addons.includes(o.name)).reduce((n, o) => n + o.price_paisa, 0)
    setDraft(x => fresh([...x.lines, { dish_id: d.id, name: d.name, size, addons, qty: Number(f.get('qty')), note: String(f.get('note')), unit }]))
    setMsg(`${d.name} added.`)
    e.currentTarget.reset()
  }
  async function send() {
    setBusy(true); setMsg('Sending…')
    const { error } = await db.rpc('place_order', { p_client: draft.id, p_items: draft.lines, ...args })
    setBusy(false)
    if (error) return setMsg(`Not sent: ${error.message}. Your order is still saved here.`)
    onSent(draft.id); setDraft(fresh()); setMsg('Order sent to the kitchen.')
  }
  if (q.isPending) return <p>Loading menu…</p>
  if (q.error) return <p role="alert">Could not load the menu: {q.error.message}</p>
  return <div>
    <input className="field" aria-label="Find a dish" placeholder="Find a dish" value={search} onChange={e => setSearch(e.target.value)} />
    <div className="max-h-96 overflow-y-auto mb-4">
      {q.data.dishes.filter(d => d.name.toLowerCase().includes(search.toLowerCase())).map(d => d.available
        ? <details key={d.id} className="card mb-2"><summary>{d.name}, {money(dealActive(d) ? d.deal_paisa! : d.price_paisa)}</summary>
          <form onSubmit={e => add(e, d)}>
            {d.sizes.length > 0 && <label>Size<select className="field" name="size">{d.sizes.map(o => <option key={o.name} value={o.name}>{o.name}, {money(o.price_paisa)}</option>)}</select></label>}
            {d.addons.map(o => <label key={o.name} className="block"><input type="checkbox" name="addon" value={o.name} /> {o.name} +{money(o.price_paisa)}</label>)}
            <label>Quantity<input className="field" name="qty" type="number" min={1} max={50} defaultValue={1} required /></label>
            <label>Note<input className="field" name="note" placeholder="Less spicy" maxLength={200} /></label>
            <button className="btn">Add to order</button>
          </form></details>
        : <p key={d.id} className="py-2">{d.name}, sold out</p>)}
    </div>
    {draft.lines.map((l, i) => <div key={i} className="flex gap-3 items-center py-1">
      <span className="me-auto">{l.qty} × {l.name} {[l.size, ...l.addons, l.note].filter(Boolean).join(', ')}, {money(l.unit * l.qty)}</span>
      <button type="button" className="btn" disabled={busy} onClick={() => setDraft(fresh(draft.lines.filter((_, j) => j !== i)))}>Remove</button>
    </div>)}
    {draft.lines.length > 0 && <button type="button" className="btn mt-3" disabled={busy} onClick={send}>Send to kitchen, {money(draft.lines.reduce((n, l) => n + l.unit * l.qty, 0))}</button>}
    <p role="status">{msg}</p>
  </div>
}
