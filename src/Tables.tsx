import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { db } from './lib'
type Row = { id: number; number: number; seats: number; token: string; active: boolean }

export default function Tables() {
  const qc = useQueryClient()
  const [qr, setQr] = useState<{ n: number; src: string; url: string } | null>(null), [msg, setMsg] = useState('')
  const q = useQuery({ queryKey: ['tables'], queryFn: async () => {
    const { data, error } = await db.from('dining_tables').select('*').order('number')
    if (error) throw error
    return data as Row[]
  }})
  function done(error: { message: string } | null) {
    setMsg(error ? `Not saved: ${error.message}` : 'Saved.')
    qc.invalidateQueries({ queryKey: ['tables'] }); qc.invalidateQueries({ queryKey: ['floor'] })
  }
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    const { error } = await db.from('dining_tables').insert({ number: Number(f.get('number')), seats: Number(f.get('seats')) })
    if (!error) form.reset()
    done(error)
  }
  async function show(t: Row) {
    const url = `${location.origin}/t/${t.token}`
    setQr({ n: t.number, url, src: await QRCode.toDataURL(url, { width: 600, margin: 2 }) })
  }
  return <div className="card">
    <h2>Table setup and QR codes</h2>
    <form onSubmit={add} className="flex flex-wrap gap-3 items-end">
      <label>Table number<input className="field" name="number" type="number" min={1} required /></label>
      <label>Seats<input className="field" name="seats" type="number" min={1} max={50} defaultValue={4} required /></label>
      <button className="btn mb-3">Add table</button>
    </form>
    <p role="status">{msg}</p>
    {q.error && <p role="alert">Could not load tables: {q.error.message}</p>}
    {q.data?.map(t => <div key={t.id} className="flex gap-3 items-center py-1">
      <span className="me-auto">Table {t.number}, {t.seats} seats{!t.active && ', off'}</span>
      <button type="button" className="btn" onClick={() => show(t)}>Show QR</button>
      <button type="button" className="btn" onClick={async () => done((await db.from('dining_tables').update({ active: !t.active }).eq('id', t.id).select().single()).error)}>{t.active ? 'Turn off' : 'Turn on'}</button>
    </div>)}
    {qr && <div className="mt-4"><img src={qr.src} alt={`QR code for table ${qr.n}`} width={240} /><p className="text-sm break-all">{qr.url}</p><a className="btn" href={qr.src} download={`table-${qr.n}.png`}>Download QR</a></div>}
  </div>
}
