import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { db } from './lib'
export type Field = [name: string, label: string, type?: 'text' | 'number' | 'date' | 'checkbox']
type Row = Record<string, any> & { id: number }

export default function Crud({ table, title, fields, line }: { table: string; title: string; fields: Field[]; line: (r: Row) => string }) {
  const qc = useQueryClient()
  const [edit, setEdit] = useState<Row | null>(null), [msg, setMsg] = useState(''), [confirm, setConfirm] = useState(0), [search, setSearch] = useState('')
  const q = useQuery({ queryKey: [table], queryFn: async () => {
    const { data, error } = await db.from(table).select('*').order('id', { ascending: false })
    if (error) throw error
    return data as Row[]
  }})
  const done = (error: { message: string } | null) => { setMsg(error ? `Not saved: ${error.message}` : 'Saved.'); setConfirm(0); qc.invalidateQueries({ queryKey: [table] }) }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    const row = Object.fromEntries(fields.map(([n, , t]) => [n, t === 'checkbox' ? f.has(n) : t === 'number' ? Number(f.get(n)) : t === 'date' ? f.get(n) || null : String(f.get(n)).trim()]))
    const { error } = await (edit ? db.from(table).update(row).eq('id', edit.id).select().single() : db.from(table).insert(row))
    if (!error) { form.reset(); setEdit(null) }
    done(error)
  }
  return <div className="card">
    <h2>{title}</h2>
    <p role="status">{q.error ? `Could not load: ${q.error.message}` : msg}</p>
    <form key={edit?.id ?? 'new'} onSubmit={save}>
      {fields.map(([n, label, t = 'text'], i) => <label key={n} className="block">{label}{t === 'checkbox'
        ? <input className="ms-2 mb-3" type="checkbox" name={n} defaultChecked={edit ? edit[n] : n === 'active'} />
        : <input className="field" name={n} type={t} step="any" defaultValue={edit?.[n] ?? ''} required={i === 0 || t === 'number'} />}</label>)}
      <button className="btn">{edit ? 'Save changes' : 'Add'}</button>
      {edit && <button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button>}
    </form>
    <input className="field mt-3" aria-label={`Search ${title}`} placeholder="Search" value={search} onChange={e => setSearch(e.target.value)} />
    {q.data?.filter(r => line(r).toLowerCase().includes(search.toLowerCase())).map(r => <div key={r.id} className="flex flex-wrap gap-2 items-center py-1">
      <span className="me-auto">{line(r)}</span>
      <button type="button" className="btn" onClick={() => setEdit(r)}>Edit</button>
      <button type="button" className="btn" onClick={async () => confirm === r.id ? done((await db.from(table).delete().eq('id', r.id).select().single()).error) : setConfirm(r.id)}>{confirm === r.id ? 'Yes, delete' : 'Delete'}</button>
    </div>)}
  </div>
}
