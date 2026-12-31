import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import Waiter from './Waiter'
import Tables from './Tables'
import Kitchen from './Kitchen'
import Billing from './Billing'
import Tabs from './Tabs'
import { Audit, Expenses, History, Overview } from './Reports'
import { FrontDesk, HotelFigures, Housekeeping, RoomSetup } from './Hotel'
import { AddStaff, Attendance, Customers, Events, Inventory } from './Business'
import { Backup, Branding } from './System'
import MenuAdmin from './MenuAdmin'
import { uploadImage } from './menu'
import { db, roles, useSettings, type Profile, type Settings } from './lib'

const text = z.string().trim().max(200)
const percent = z.coerce.number().min(0).max(50)
const schema = z.object({ restaurant_name: text.min(2), hotel_name: text, phone: text, address: text, hours: text, receipt_footer: text, tax: percent, service: percent, discount: z.coerce.number().min(0).max(100) })
const labels = { restaurant_name: 'Restaurant name', hotel_name: 'Hotel name', phone: 'Phone', address: 'Address', hours: 'Opening hours', receipt_footer: 'Receipt footer', tax: 'Tax %', service: 'Service charge %', discount: 'Cashier discount limit %' }

function SettingsForm({ s }: { s: Settings }) {
  const qc = useQueryClient()
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const initial: Record<string, string | number> = { ...s, tax: s.tax_bp / 100, service: s.service_bp / 100, discount: s.discount_limit_bp / 100 }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const r = schema.safeParse(Object.fromEntries(new FormData(e.currentTarget)))
    if (!r.success) return setMsg('Check the name (2+ letters) and percentages (tax and service 0 to 50, discount 0 to 100).')
    setBusy(true)
    const { tax, service, discount, ...rest } = r.data
    const { error } = await db.from('settings').update({ ...rest, tax_bp: Math.round(tax * 100), service_bp: Math.round(service * 100), discount_limit_bp: Math.round(discount * 100) }).eq('id', 1).select().single()
    setBusy(false)
    setMsg(error ? `Not saved: ${error.message}` : 'Settings saved.')
    if (!error) qc.invalidateQueries({ queryKey: ['settings'] })
  }
  return <form onSubmit={save} className="card">
    <h2>Restaurant settings</h2>
    {Object.entries(labels).map(([k, label]) => <label key={k}>{label}<input className="field" name={k} defaultValue={initial[k]} /></label>)}
    <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
    <p role="status" className="mt-3">{msg}</p>
  </form>
}

function Staff({ me }: { me: string }) {
  const qc = useQueryClient()
  const [confirm, setConfirm] = useState(''), [error, setError] = useState('')
  const q = useQuery({ queryKey: ['staff'], queryFn: async () => {
    const { data, error } = await db.from('profiles').select('*').order('full_name')
    if (error) throw error
    return data as Profile[]
  }})
  async function change(id: string, patch: Partial<Profile>) {
    const { error } = await db.from('profiles').update(patch).eq('id', id).select().single()
    setError(error ? `Not saved: ${error.message}` : ''); setConfirm('')
    qc.invalidateQueries({ queryKey: ['staff'] })
  }
  if (q.isPending) return <p>Loading staff…</p>
  if (q.error) return <p role="alert">Could not load staff: {q.error.message}</p>
  return <div className="card">
    <h2>Staff accounts</h2>
    {error && <p role="alert">{error}</p>}
    {q.data.map(p => <div key={p.id} className="flex flex-wrap gap-3 items-center py-2">
      <span className="me-auto">{p.full_name}{p.id === me && ' (you)'}{!p.active && ', disabled'}</span>
      {p.id !== me && <>
        <form className="flex gap-2" onSubmit={async e => {
          e.preventDefault()
          const form = e.currentTarget
          const { data, error } = await db.functions.invoke('create-staff', { body: { action: 'password', id: p.id, password: new FormData(form).get('password') } })
          if (!error) form.reset()
          setError(error ? 'Password not changed. Check that the create-staff function is deployed.' : data.message)
        }}><input className="btn" name="password" type="password" minLength={8} autoComplete="new-password" placeholder="New password" aria-label={`New password for ${p.full_name}`} required /><button className="btn">Reset</button></form>
        <select className="btn" aria-label={`Role for ${p.full_name}`} value={p.role} onChange={e => change(p.id, { role: e.target.value as Profile['role'] })}>
          {roles.map(r => <option key={r}>{r}</option>)}
        </select>
        {confirm === p.id
          ? <><button className="btn" onClick={() => change(p.id, { active: false })}>Yes, disable</button><button className="btn" onClick={() => setConfirm('')}>Keep active</button></>
          : <button className="btn" onClick={() => p.active ? setConfirm(p.id) : change(p.id, { active: true })}>{p.active ? 'Disable' : 'Enable'}</button>}
      </>}
    </div>)}
  </div>
}

function Hero() {
  const qc = useQueryClient()
  const [msg, setMsg] = useState('')
  async function pick(file?: File) {
    if (!file) return
    setMsg('Uploading…')
    try {
      const { error } = await db.from('settings').update({ hero_url: await uploadImage(file) }).eq('id', 1).select().single()
      if (error) throw error
      setMsg('Home photo saved.'); qc.invalidateQueries({ queryKey: ['settings'] })
    } catch (e) { setMsg(`Not saved: ${(e as Error).message}`) }
  }
  return <div className="card"><label>Home page photo<input className="field" type="file" accept="image/*" onChange={e => pick(e.target.files?.[0])} /></label><p role="status">{msg}</p></div>
}

export default function Owner({ me }: { me: string }) {
  const s = useSettings()
  return <Tabs tabs={{
    Overview: <><Overview /><HotelFigures /></>, 'Front desk': <FrontDesk />, Rooms: <div className="grid gap-6"><Housekeeping /><RoomSetup /></div>, Orders: <History />, Expenses: <Expenses />,
    Floor: <div className="grid gap-6"><Kitchen canTime /><Waiter /><Billing manager /></div>,
    Menu: <MenuAdmin />, Tables: <Tables />,
    Settings: <div className="grid gap-6">{s.data ? <SettingsForm s={s.data} /> : <p>{s.error ? s.error.message : 'Loading settings…'}</p>}<Branding /><Hero /><Backup /></div>,
    Staff: <div className="grid gap-6"><AddStaff /><Staff me={me} /><Attendance /></div>, Inventory: <Inventory />, Customers: <Customers manager />, Events: <Events />, 'Audit log': <Audit />,
  }} />
}
