import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { db } from './lib'
import { money, uploadImage } from './menu'
import OrderBuilder from './OrderBuilder'
type Booking = { id: number; guest_name: string; phone: string; guests: number; check_in: string; check_out: string; status: string; rooms: { number: string } }
type Reservation = { id: number; guest_name: string; phone: string; guests: number; starts_at: string; occasion: string; requests: string; status: string; dining_tables: { number: number } }
type Room = { id: number; number: string; housekeeping: string; note: string; room_types: { name: string } }
type RoomType = { id: number; name: string; description: string; capacity: number; rate_paisa: number; image_url: string; active: boolean }

function useRpc(key: string) {
  const qc = useQueryClient(), [msg, setMsg] = useState('')
  async function rpc(name: string, args: object) {
    const { error } = await db.rpc(name, args)
    setMsg(error ? `Not done: ${error.message}` : 'Done.'); qc.invalidateQueries({ queryKey: [key] })
  }
  return { rpc, msg, setMsg, refresh: () => qc.invalidateQueries({ queryKey: [key] }) }
}

export function FrontDesk() {
  const { rpc, msg } = useRpc('desk'), [order, setOrder] = useState(0)
  const q = useQuery({ queryKey: ['desk'], refetchInterval: 10000, queryFn: async () => {
    const [b, r] = await Promise.all([
      db.from('bookings').select('*,rooms(number)').in('status', ['booked', 'checked_in']).order('check_in'),
      db.from('reservations').select('*,dining_tables(number)').in('status', ['booked', 'seated']).order('starts_at')])
    if (b.error || r.error) throw b.error || r.error
    return { bookings: b.data as unknown as Booking[], reservations: r.data as unknown as Reservation[] }
  }})
  if (!q.data) return <p>{q.error ? `Could not load the front desk: ${q.error.message}` : 'Loading front desk…'}</p>
  return <div className="card">
    <p role="status">{msg}</p>
    <h2>Room bookings</h2>
    {q.data.bookings.length === 0 && <p>No active bookings.</p>}
    {q.data.bookings.map(b => <div key={b.id} className="card mb-2">
      <p>Room {b.rooms.number}, {b.guest_name}, {b.phone}, {b.guests} guests</p>
      <p>{b.check_in} to {b.check_out}, {b.status.replace('_', ' ')}</p>
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); rpc('booking_action', { p_booking: b.id, p_action: 'dates', p_out: new FormData(e.currentTarget).get('out') }) }}>
        <input className="btn" name="out" type="date" aria-label="New check-out date" defaultValue={b.check_out} required /><button className="btn">Change check-out</button>
      </form>
      <div className="flex flex-wrap gap-2 mt-2">
        {b.status === 'booked' ? <>
          <button type="button" className="btn" onClick={() => rpc('booking_action', { p_booking: b.id, p_action: 'check_in' })}>Check in</button>
          <button type="button" className="btn" onClick={() => rpc('booking_action', { p_booking: b.id, p_action: 'cancel' })}>Cancel booking</button>
        </> : <>
          <button type="button" className="btn" onClick={() => setOrder(order === b.id ? 0 : b.id)}>{order === b.id ? 'Close room service' : 'Room service'}</button>
          <button type="button" className="btn" onClick={() => rpc('create_room_bill', { p_booking: b.id })}>Make checkout bill</button>
        </>}
      </div>
      {order === b.id && <OrderBuilder draftKey={`draft-room-${b.id}`} args={{ p_booking: b.id }} onSent={() => {}} />}
    </div>)}
    <p className="my-3">The cashier takes the checkout payment in Billing. The guest is checked out when it is paid.</p>
    <h2>Table reservations</h2>
    {q.data.reservations.length === 0 && <p>No upcoming reservations.</p>}
    {q.data.reservations.map(r => <div key={r.id} className="card mb-2">
      <p>Table {r.dining_tables?.number}, {new Date(r.starts_at).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}, {r.status}</p>
      <p>{r.guest_name}, {r.phone}, {r.guests} guests {r.occasion} {r.requests}</p>
      <div className="flex flex-wrap gap-2">{(r.status === 'booked' ? [['seated', 'Seated'], ['no_show', 'No show'], ['cancelled', 'Cancel']] : [['completed', 'Finished']]).map(([v, label]) => <button type="button" key={v} className="btn" onClick={() => rpc('reservation_status', { p_id: r.id, p_status: v })}>{label}</button>)}</div>
    </div>)}
  </div>
}

export function Housekeeping() {
  const { rpc, msg } = useRpc('rooms')
  const q = useQuery({ queryKey: ['rooms'], refetchInterval: 10000, queryFn: async () => {
    const { data, error } = await db.from('rooms').select('*,room_types(name)').order('number')
    if (error) throw error
    return data as unknown as Room[]
  }})
  return <div className="card">
    <h2>Housekeeping</h2>
    <p role="status">{q.error ? `Could not load rooms: ${q.error.message}` : msg}</p>
    {q.data?.length === 0 && <p>No rooms yet.</p>}
    {q.data?.map(r => <form key={`${r.id}-${r.housekeeping}`} className="flex flex-wrap gap-2 items-center py-2" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); rpc('set_housekeeping', { p_room: r.id, p_status: f.get('status'), p_note: f.get('note') }) }}>
      <span className="me-auto">Room {r.number}, {r.room_types.name}</span>
      <select className="btn" name="status" aria-label="Status" defaultValue={r.housekeeping}>{[['dirty', 'Dirty'], ['cleaning', 'Cleaning'], ['ready', 'Ready'], ['out_of_order', 'Out of order']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <input className="btn" name="note" aria-label="Note" placeholder="Note" defaultValue={r.note} />
      <button className="btn">Save</button>
    </form>)}
  </div>
}

export function RoomSetup() {
  const { msg, setMsg, refresh } = useRpc('roomtypes'), [edit, setEdit] = useState<RoomType | null>(null)
  const q = useQuery({ queryKey: ['roomtypes'], queryFn: async () => {
    const { data, error } = await db.from('room_types').select('*').order('name')
    if (error) throw error
    return data as RoomType[]
  }})
  async function saveType(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form), file = f.get('image') as File
    try {
      const row = { name: f.get('name'), description: f.get('description'), capacity: Number(f.get('capacity')), rate_paisa: Math.round(Number(f.get('rate')) * 100), active: f.has('active'), image_url: file.size ? await uploadImage(file) : edit?.image_url ?? '' }
      const { error } = await (edit ? db.from('room_types').update(row).eq('id', edit.id).select().single() : db.from('room_types').insert(row))
      if (error) throw error
      form.reset(); setEdit(null); setMsg('Saved.'); refresh()
    } catch (err) { setMsg(`Not saved: ${(err as Error).message}`) }
  }
  async function addRoom(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    const { error } = await db.from('rooms').insert({ number: f.get('number'), type_id: Number(f.get('type')) })
    setMsg(error ? `Not saved: ${error.message}` : 'Room added.')
    if (!error) form.reset()
  }
  return <div className="card">
    <h2>Room types</h2>
    <p role="status">{q.error ? `Could not load: ${q.error.message}` : msg}</p>
    {q.data?.map(t => <p key={t.id} className="py-1">{t.name}, {money(t.rate_paisa)}{!t.active && ', hidden'} <button type="button" className="btn" onClick={() => setEdit(t)}>Edit</button></p>)}
    <form key={edit?.id ?? 'new'} onSubmit={saveType}>
      <label>Name<input className="field" name="name" defaultValue={edit?.name} minLength={2} required /></label>
      <label>Description<input className="field" name="description" defaultValue={edit?.description} /></label>
      <label>Guests allowed<input className="field" name="capacity" type="number" min={1} max={20} defaultValue={edit?.capacity ?? 2} required /></label>
      <label>Rate per night (Rs)<input className="field" name="rate" type="number" min={1} step={0.01} defaultValue={edit ? edit.rate_paisa / 100 : ''} required /></label>
      <label>Photo<input className="field" name="image" type="file" accept="image/*" /></label>
      <label className="me-3"><input type="checkbox" name="active" defaultChecked={edit?.active ?? true} /> Show to customers</label>
      <button className="btn">{edit ? 'Save room type' : 'Add room type'}</button>
      {edit && <button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button>}
    </form>
    <h2 className="mt-5">Add a room</h2>
    <form onSubmit={addRoom} className="flex flex-wrap gap-2">
      <input className="btn" name="number" aria-label="Room number" placeholder="Room number" required />
      <select className="btn" name="type" aria-label="Room type" required>{q.data?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
      <button className="btn">Add room</button>
    </form>
  </div>
}

export function HotelFigures() {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' })
  const q = useQuery({ queryKey: ['hotel', today], refetchInterval: 15000, queryFn: async () => {
    const { data, error } = await db.rpc('hotel_report', { p_from: today.slice(0, 8) + '01', p_to: today })
    if (error) throw error
    return data as { room_sales: number; occupied: number; rooms: number }
  }})
  return <div className="card mt-4"><h2>Hotel</h2>{q.data ? <p>Occupied rooms now: {q.data.occupied} of {q.data.rooms}. Room revenue this month: {money(q.data.room_sales)}.</p> : <p>{q.error ? q.error.message : 'Loading…'}</p>}</div>
}
