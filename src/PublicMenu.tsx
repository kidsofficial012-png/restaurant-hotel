import { useState } from 'react'
import { dealActive, money, useMenu, type Dish } from './menu'

export function DishCard({ d }: { d: Dish }) {
  return <article className="card" style={{ opacity: d.available ? 1 : 0.5 }}>
    {d.image_url && <img src={d.image_url} alt={d.name} loading="lazy" className="w-full h-40 object-cover mb-3" />}
    <h3 className="font-semibold">{d.name}</h3>
    <p>{dealActive(d) ? <><s>{money(d.price_paisa)}</s> {money(d.deal_paisa!)}</> : money(d.price_paisa)}{!d.available && ', sold out'}</p>
    <p className="text-sm">{d.description}</p>
    <p className="text-sm">{[d.vegetarian && 'Vegetarian', d.spice > 0 && `Spice ${d.spice}/3`, d.allergens && `Contains ${d.allergens}`].filter(Boolean).join(', ')}</p>
    {d.sizes.length > 0 && <p className="text-sm">Sizes: {d.sizes.map(o => `${o.name} ${money(o.price_paisa)}`).join(', ')}</p>}
    {d.addons.length > 0 && <p className="text-sm">Add-ons: {d.addons.map(o => `${o.name} +${money(o.price_paisa)}`).join(', ')}</p>}
  </article>
}

export default function PublicMenu() {
  const q = useMenu()
  const [search, setSearch] = useState(''), [cat, setCat] = useState(0), [veg, setVeg] = useState(false)
  if (q.isPending) return <p>Loading menu…</p>
  if (q.error) return <p role="alert">Could not load the menu: {q.error.message}</p>
  const shown = q.data.dishes.filter(d => (!cat || d.category_id === cat) && (!veg || d.vegetarian) && `${d.name} ${d.description}`.toLowerCase().includes(search.toLowerCase()))
  return <>
    <h2>Menu</h2>
    <input className="field" aria-label="Search dishes" placeholder="Search dishes" value={search} onChange={e => setSearch(e.target.value)} />
    <div className="flex flex-wrap gap-3 items-center mb-6">
      <select className="btn" aria-label="Category" value={cat} onChange={e => setCat(Number(e.target.value))}>
        <option value={0}>All categories</option>{q.data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <label><input type="checkbox" checked={veg} onChange={e => setVeg(e.target.checked)} /> Vegetarian only</label>
    </div>
    {shown.length === 0 ? <p>No dishes match.</p> : q.data.categories.filter(c => shown.some(d => d.category_id === c.id)).map(c => <section key={c.id} className="mb-8">
      <h2>{c.name}</h2>
      <div className="grid gap-4 sm:grid-cols-2">{shown.filter(d => d.category_id === c.id).map(d => <DishCard key={d.id} d={d} />)}</div>
    </section>)}
  </>
}
