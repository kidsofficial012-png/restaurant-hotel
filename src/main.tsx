import { StrictMode, useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import type { Session } from '@supabase/supabase-js'
import { configured, db, useSettings, type Profile } from './lib'
import Owner from './Owner'
import MenuAdmin from './MenuAdmin'
import PublicMenu, { DishCard } from './PublicMenu'
import { useMenu } from './menu'
import Waiter from './Waiter'
import Guest from './Guest'
import Tables from './Tables'
import Kitchen from './Kitchen'
import Billing from './Billing'
import Tabs from './Tabs'
import { Expenses, History, Overview } from './Reports'
import Book from './Book'
import { FrontDesk, HotelFigures, Housekeeping, RoomSetup } from './Hotel'
import { AddStaff, Attendance, ClockButton, Customers, Events, GuestLookup, Inventory } from './Business'
import { lang, startLanguage, switchLanguage } from './i18n'
import { OfflineBanner } from './System'
import './index.css'

function Login() {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError('')
    const f = new FormData(e.currentTarget)
    const { error } = await db.auth.signInWithPassword({ email: String(f.get('email')), password: String(f.get('password')) })
    if (error) setError(error.message)
    setBusy(false)
  }
  return <form onSubmit={submit} className="card max-w-sm mx-auto">
    <h2>Staff login</h2>
    <label>Email<input className="field" name="email" type="email" required /></label>
    <label>Password<input className="field" name="password" type="password" required /></label>
    <button className="btn" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    {error && <p role="alert" className="mt-3">{error}</p>}
  </form>
}

function Dashboard({ session }: { session: Session }) {
  const q = useQuery({ queryKey: ['me', session.user.id], queryFn: async () => {
    const { data, error } = await db.from('profiles').select('*').eq('id', session.user.id).single()
    if (error) throw error
    return data as Profile
  }})
  if (q.isPending) return <p>Loading your account…</p>
  if (q.error) return <p role="alert">Could not load your account: {q.error.message}</p>
  if (!q.data.active) return <p>This account is disabled. Ask the owner to enable it.</p>
  if (q.data.role === 'owner') return <Owner me={q.data.id} />
  if (q.data.role === 'manager') return <Tabs tabs={{ Overview: <><Overview /><HotelFigures /></>, 'Front desk': <FrontDesk />, Rooms: <div className="grid gap-6"><Housekeeping /><RoomSetup /></div>, Orders: <History />, Expenses: <Expenses />, Floor: <div className="grid gap-6"><Kitchen canTime /><Waiter /><Billing manager /></div>, Menu: <MenuAdmin />, Tables: <Tables />, Inventory: <Inventory />, Customers: <Customers manager />, Events: <Events />, Attendance: <Attendance /> }} />
  if (q.data.role === 'waiter') return <div className="grid gap-6"><GuestLookup /><Waiter /></div>
  if (q.data.role === 'receptionist') return <Tabs tabs={{ 'Front desk': <FrontDesk />, Housekeeping: <Housekeeping />, Customers: <Customers />, Events: <Events /> }} />
  if (q.data.role === 'housekeeping') return <Housekeeping />
  if (q.data.role === 'cook') return <Kitchen />
  if (q.data.role === 'cashier') return <Billing />
  return <div className="card"><h2>{q.data.full_name}</h2><p>Signed in as {q.data.role}.</p></div>
}

function Home() {
  const s = useSettings(), menu = useMenu()
  if (s.isPending) return <p>Loading…</p>
  if (s.error) return <p role="alert">Could not load the page: {s.error.message}</p>
  const signature = menu.data?.dishes.filter(d => d.signature) ?? []
  return <section className="py-8 text-center">
    {s.data.hero_url && <img src={s.data.hero_url} alt={s.data.restaurant_name} className="w-full max-h-96 object-cover mb-8" />}
    <h1>{s.data.restaurant_name}</h1><p className="mt-2 text-lg">{s.data.hotel_name}</p>
    <p className="mt-8">{s.data.hours}</p><p>{s.data.address}</p><p>{s.data.phone}</p>
    <p className="my-6"><Link className="btn" to="/menu">View menu</Link></p>
    {menu.error && <p role="alert">Could not load dishes: {menu.error.message}</p>}
    {signature.length > 0 && <><h2>Signature dishes</h2><div className="grid gap-4 sm:grid-cols-2 text-left">{signature.map(d => <DishCard key={d.id} d={d} />)}</div></>}
  </section>
}

function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'dark')
  const settings = useSettings()
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((_e, s) => { setSession(s); if (!s) client.removeQueries({ queryKey: ['me'] }) })
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('theme', theme) }, [theme])
  useEffect(() => { if (settings.data) document.title = settings.data.restaurant_name }, [settings.data])
  useEffect(() => {
    const style = document.documentElement.style
    if (settings.data?.accent) style.setProperty('--gold', settings.data.accent)
    else style.removeProperty('--gold')
  }, [settings.data?.accent])
  return <div className="max-w-4xl mx-auto p-4">
    <nav className="flex flex-wrap gap-3 items-center mb-8">
      <Link to="/" className="me-auto flex items-center gap-2">{settings.data?.logo_url && <img src={settings.data.logo_url} alt="" className="h-9" />}{settings.data?.restaurant_name}</Link>
      <Link className="btn" to="/menu">Menu</Link>
      <Link className="btn" to="/book">Book</Link>
      <button type="button" className="btn" data-no-translate onClick={switchLanguage}>{lang() === 'ur' ? 'English' : 'اردو'}</button>
      <button className="btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</button>
      {session ? <><ClockButton /><Link className="btn" to="/dashboard">Dashboard</Link><button className="btn" onClick={() => db.auth.signOut()}>Sign out</button></>
        : <Link className="btn" to="/login">Staff login</Link>}
    </nav>
    <OfflineBanner />
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/menu" element={<PublicMenu />} />
      <Route path="/t/:token" element={<Guest />} />
      <Route path="/book" element={<Book />} />
      <Route path="/login" element={session ? <Navigate to="/dashboard" /> : <Login />} />
      <Route path="/dashboard" element={session === undefined ? <p>Loading…</p> : session ? <Dashboard session={session} /> : <Navigate to="/login" />} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  </div>
}

const client = new QueryClient()
createRoot(document.getElementById('root')!).render(<StrictMode>{configured
  ? <QueryClientProvider client={client}><BrowserRouter><App /></BrowserRouter></QueryClientProvider>
  : <p className="p-6">Setup needed: add the Supabase URL and anon key to .env.local, then restart.</p>}</StrictMode>)
startLanguage()
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js')
