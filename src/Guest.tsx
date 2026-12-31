import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { db } from './lib'
import OrderBuilder from './OrderBuilder'
type View = { table: number; orders: { id: string; status: string; items: string[] }[] }

export default function Guest() {
  const { token = '' } = useParams(), qc = useQueryClient()
  const [ids, setIds] = useState<string[]>(() => JSON.parse(localStorage.getItem(`mine-${token}`) || '[]'))
  const [msg, setMsg] = useState('')
  const q = useQuery({ queryKey: ['guest', token, ids], refetchInterval: 5000, queryFn: async () => {
    const { data, error } = await db.rpc('guest_view', { p_token: token, p_ids: ids })
    if (error) throw error
    return data as View | null
  }})
  async function signal(p_kind: 'waiter' | 'bill') {
    const { error } = await db.rpc('guest_signal', { p_token: token, p_kind })
    setMsg(error ? error.message : p_kind === 'bill' ? 'Your bill has been requested.' : 'A waiter has been called.')
  }
  function sent(id: string) {
    const next = [...ids, id].slice(-10)
    localStorage.setItem(`mine-${token}`, JSON.stringify(next)); setIds(next); qc.invalidateQueries({ queryKey: ['guest'] })
  }
  if (q.isPending && ids.length === 0) return <p>Loading your table…</p>
  if (q.data === null) return <p role="alert">This QR code is not valid. Please ask a waiter.</p>
  return <>
    <h2>{q.data ? `Table ${q.data.table}` : 'Your table'}</h2>
    {q.error && <p role="alert">Could not refresh: {q.error.message}</p>}
    <div className="flex gap-3"><button type="button" className="btn" onClick={() => signal('waiter')}>Call waiter</button><button type="button" className="btn" onClick={() => signal('bill')}>Request bill</button></div>
    <p role="status">{msg}</p>
    {q.data?.orders.map(o => <div key={o.id} className="card my-3"><p>Status: {o.status}</p>{o.items.map((i, n) => <p key={n}>{i}</p>)}</div>)}
    <h2>Order food</h2>
    <OrderBuilder draftKey={`draft-${token}`} args={{ p_token: token }} onSent={sent} />
  </>
}
