import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { db } from './lib'
import { money, uploadImage, useMenu, type Dish, type Option } from './menu'

const parse = (text: string): Option[] => text.split('\n').filter(l => l.trim()).map(l => {
  const [name, price] = l.split('=')
  if (!name.trim() || !price?.trim() || !(Number(price) >= 0)) throw new Error(`Write "${l}" as Name=Price`)
  return { name: name.trim(), price_paisa: Math.round(Number(price) * 100) }
})
const unparse = (o: Option[] = []) => o.map(x => `${x.name}=${x.price_paisa / 100}`).join('\n')

const after = (list: { sort: number }[]) => Math.max(-1, ...list.map(x => x.sort)) + 1
const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' })

export default function MenuAdmin() {
  const q = useMenu(), qc = useQueryClient()
  const [edit, setEdit] = useState<Partial<Dish> | null>(null), [msg, setMsg] = useState(''), [confirm, setConfirm] = useState(''), [busy, setBusy] = useState(false)
  if (q.isPending) return <p>Loading menu…</p>
  if (q.error) return <p role="alert">Could not load the menu: {q.error.message}</p>
  const { categories, dishes } = q.data

  async function run(job: () => PromiseLike<{ error: { message: string } | null }>, done: string) {
    setBusy(true); setConfirm('')
    const { error } = await job()
    setBusy(false); setMsg(error ? `Not saved: ${error.message}` : done)
    await qc.invalidateQueries({ queryKey: ['menu'] })
    return !error
  }
  async function move(table: 'categories' | 'menu_items', list: { id: number }[], i: number, step: number) {
    const next = [...list];
    [next[i], next[i + step]] = [next[i + step], next[i]]
    await run(async () => {
      const results = await Promise.all(next.map((x, sort) => db.from(table).update({ sort }).eq('id', x.id).select().single()))
      return { error: results.find(r => r.error)?.error ?? null }
    }, 'Order saved.')
  }
  async function saveCategory(e: FormEvent<HTMLFormElement>, id?: number) {
    e.preventDefault()
    const form = e.currentTarget, name = String(new FormData(form).get('name')).trim()
    const ok = await run(() => id ? db.from('categories').update({ name }).eq('id', id).select().single() : db.from('categories').insert({ name, sort: after(categories) }), 'Category saved.')
    if (ok && !id) form.reset()
  }
  async function saveDish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget), s = (k: string) => String(f.get(k) ?? '').trim()
    setBusy(true)
    try {
      const file = f.get('image') as File
      const row = {
        category_id: Number(s('category_id')), name: s('name'), description: s('description'), allergens: s('allergens'), station: s('station') || 'kitchen',
        price_paisa: Math.round(Number(s('price')) * 100), deal_paisa: s('deal') ? Math.round(Number(s('deal')) * 100) : null,
        deal_from: s('deal_from') || null, deal_to: s('deal_to') || null, prep_minutes: Number(s('prep')), spice: Number(s('spice')),
        vegetarian: f.has('vegetarian'), signature: f.has('signature'), available: f.has('available'),
        sizes: parse(s('sizes')), addons: parse(s('addons')),
        image_url: file.size ? await uploadImage(file) : edit?.image_url ?? '',
      }
      if (!row.deal_from !== !row.deal_to) throw new Error('Set both deal start and deal end, or neither')
      if (row.deal_paisa && row.deal_paisa >= row.price_paisa) throw new Error('Deal price must be lower than the price')
      const ok = await run(() => edit?.id ? db.from('menu_items').update(row).eq('id', edit.id).select().single() : db.from('menu_items').insert({ ...row, sort: after(dishes) }), 'Dish saved.')
      if (ok) setEdit(null)
    } catch (err) { setMsg(`Not saved: ${(err as Error).message}`); setBusy(false) }
  }
  const del = (table: 'categories' | 'menu_items', id: number) => confirm === table + id
    ? <><button type="button" className="btn" onClick={() => run(() => db.from(table).delete().eq('id', id).select().single(), 'Deleted.')}>Yes, delete</button><button type="button" className="btn" onClick={() => setConfirm('')}>Keep</button></>
    : <button type="button" className="btn" onClick={() => setConfirm(table + id)}>Delete</button>
  const arrows = (table: 'categories' | 'menu_items', list: { id: number }[], i: number) => <>
    <button type="button" className="btn" aria-label="Move up" disabled={busy || i === 0} onClick={() => move(table, list, i, -1)}>↑</button>
    <button type="button" className="btn" aria-label="Move down" disabled={busy || i === list.length - 1} onClick={() => move(table, list, i, 1)}>↓</button>
  </>
  const input = (name: string, label: string, value: string | number, type = 'text', required = false) =>
    <label>{label}<input className="field" name={name} type={type} defaultValue={value} required={required} min={type === 'number' ? 1 : undefined} step={type === 'number' ? '0.01' : undefined} /></label>

  return <div className="card">
    <h2>Menu</h2>
    <p role="status">{msg}</p>
    <form onSubmit={e => saveCategory(e)} className="flex gap-3 items-center"><input className="field" name="name" aria-label="New category" placeholder="New category" minLength={2} required /><button className="btn" disabled={busy}>Add category</button></form>
    {categories.map((c, i) => {
      const own = dishes.filter(d => d.category_id === c.id)
      return <section key={c.id} className="mb-5">
        <form onSubmit={e => saveCategory(e, c.id)} className="flex flex-wrap gap-2 items-center">
          <input className="field flex-1" name="name" aria-label="Category name" defaultValue={c.name} minLength={2} required />
          <button className="btn" disabled={busy}>Rename</button>{arrows('categories', categories, i)}
          {own.length === 0 && <span>{del('categories', c.id)}</span>}
        </form>
        {own.map((d, j) => <div key={d.id} className="flex flex-wrap gap-2 items-center py-1">
          <span className="me-auto">{d.name}, {money(d.price_paisa)}</span>
          <button className="btn" disabled={busy} onClick={() => run(() => db.from('menu_items').update({ available: !d.available }).eq('id', d.id).select().single(), 'Availability saved.')}>{d.available ? 'Mark sold out' : 'Mark available'}</button>
          <button type="button" className="btn" onClick={() => setEdit(d)}>Edit</button>{arrows('menu_items', own, j)}{del('menu_items', d.id)}
        </div>)}
        <button type="button" className="btn" onClick={() => setEdit({ category_id: c.id, available: true, prep_minutes: 15 })}>Add dish to {c.name}</button>
      </section>
    })}
    {edit && <form key={edit.id ?? `new${edit.category_id}`} onSubmit={saveDish} className="card" ref={reveal}>
      <h2>{edit.id ? 'Edit dish' : 'New dish'}</h2>
      <label>Category<select className="field" name="category_id" defaultValue={edit.category_id}>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      {input('name', 'Name', edit.name ?? '', 'text', true)}
      {input('description', 'Description', edit.description ?? '')}
      {input('price', 'Price (Rs)', edit.price_paisa ? edit.price_paisa / 100 : '', 'number', true)}
      {input('deal', 'Deal price (Rs, optional)', edit.deal_paisa ? edit.deal_paisa / 100 : '', 'number')}
      {input('deal_from', 'Deal starts (optional)', edit.deal_from ?? '', 'time')}
      {input('deal_to', 'Deal ends (optional)', edit.deal_to ?? '', 'time')}
      <label>Preparation minutes<input className="field" name="prep" type="number" min={1} max={240} defaultValue={edit.prep_minutes} required /></label>
      {input('station', 'Kitchen station', edit.station ?? 'kitchen')}
      {input('allergens', 'Allergens', edit.allergens ?? '')}
      <label>Spice level (0 to 3)<input className="field" name="spice" type="number" min={0} max={3} defaultValue={edit.spice ?? 0} /></label>
      <label>Sizes, one per line as Name=Price<textarea className="field" name="sizes" defaultValue={unparse(edit.sizes)} /></label>
      <label>Add-ons, one per line as Name=Price<textarea className="field" name="addons" defaultValue={unparse(edit.addons)} /></label>
      <label>Photo<input className="field" name="image" type="file" accept="image/*" /></label>
      {(['vegetarian', 'signature', 'available'] as const).map(k => <label key={k} className="me-4"><input type="checkbox" name={k} defaultChecked={edit[k]} /> {k}</label>)}
      <div className="flex gap-3 mt-3"><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save dish'}</button><button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button></div>
      <p role="status">{msg}</p>
    </form>}
  </div>
}
