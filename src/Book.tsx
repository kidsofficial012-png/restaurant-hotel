import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Contact } from './Business'
import { db } from './lib'
import { money } from './menu'
type Room = { id: number; name: string; description: string; capacity: number; rate: number; image: string; free: number }
const day = (add: number) => new Date(Date.now() + add * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' })

export default function Book() {
  const qc = useQueryClient()
  const [from, setFrom] = useState(day(0)), [to, setTo] = useState(day(1)), [msg, setMsg] = useState(''), [roomMsg, setRoomMsg] = useState(''), [busy, setBusy] = useState(false)
  const [tableId, setTableId] = useState(() => crypto.randomUUID()), [roomId, setRoomId] = useState(() => crypto.randomUUID())
  const q = useQuery({ queryKey: ['availability', from, to], queryFn: async () => {
    const { data, error } = await db.rpc('room_availability', { p_in: from, p_out: to })
    if (error) throw error
    return data as Room[]
  }})
  async function reserve(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    setBusy(true)
    const { data, error } = await db.rpc('create_reservation', { p_client: tableId, p_name: f.get('name'), p_phone: f.get('phone'), p_guests: Number(f.get('guests')), p_date: f.get('date'), p_time: f.get('time'), p_occasion: f.get('occasion'), p_requests: f.get('requests') })
    setBusy(false)
    setMsg(error ? error.message : `Table reserved. Your reservation number is ${data}.`)
    if (!error) { form.reset(); setTableId(crypto.randomUUID()) }
  }
  async function book(e: FormEvent<HTMLFormElement>, type: number) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true)
    const { data, error } = await db.rpc('book_room', { p_client: roomId, p_type: type, p_in: from, p_out: to, p_guests: Number(f.get('guests')), p_name: f.get('name'), p_phone: f.get('phone') })
    setBusy(false)
    setRoomMsg(error ? error.message : `Room booked from ${from} to ${to}. Your booking number is ${data}.`)
    if (!error) { setRoomId(crypto.randomUUID()); qc.invalidateQueries({ queryKey: ['availability'] }) }
  }
  const field = (name: string, label: string, type = 'text', required = true) => <label>{label}<input className="field" name={name} type={type} required={required} min={type === 'number' ? 1 : type === 'date' ? day(0) : undefined} /></label>
  return <div className="grid gap-6">
    <form onSubmit={reserve} className="card">
      <h2>Reserve a table</h2>
      {field('name', 'Name')}{field('phone', 'Phone', 'tel')}{field('guests', 'Guests', 'number')}{field('date', 'Date', 'date')}{field('time', 'Time', 'time')}{field('occasion', 'Occasion', 'text', false)}{field('requests', 'Special requests', 'text', false)}
      <button className="btn" disabled={busy}>Reserve table</button>
      <p role="status">{msg}</p>
    </form>
    <div className="card">
      <h2>Book a room</h2>
      <label>Check-in<input className="field" type="date" min={day(0)} value={from} onChange={e => e.target.value && setFrom(e.target.value)} /></label>
      <label>Check-out<input className="field" type="date" min={day(1)} value={to} onChange={e => e.target.value && setTo(e.target.value)} /></label>
      <p role="status">{roomMsg}</p>
      {to <= from ? <p>Check-out must be after check-in.</p> : q.error ? <p role="alert">Could not load rooms: {q.error.message}</p> : q.data?.length === 0 ? <p>Rooms are not listed yet. Please call us.</p> : q.data?.map(r => <div key={r.id} className="card mb-3">
        {r.image && <img src={r.image} alt={r.name} className="w-full h-48 object-cover mb-2" />}
        <h2>{r.name}</h2><p>{r.description}</p>
        <p>{money(r.rate)} per night, up to {r.capacity} guests, {r.free} free</p>
        {r.free > 0 && <details><summary>Book this room</summary><form onSubmit={e => book(e, r.id)}>{field('name', 'Name')}{field('phone', 'Phone', 'tel')}{field('guests', 'Guests', 'number')}<button className="btn" disabled={busy}>Confirm booking</button></form></details>}
      </div>)}
    </div>
    <Contact />
  </div>
}
