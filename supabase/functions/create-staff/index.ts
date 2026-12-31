// The function checks the caller itself, so only an active owner can use it.
import { createClient } from 'npm:@supabase/supabase-js@2'
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Content-Type': 'application/json' }
const reply = (status: number, message: string) => new Response(JSON.stringify({ message }), { status, headers })
const roles = ['manager', 'waiter', 'cook', 'cashier', 'receptionist', 'housekeeping']

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS')
  const secret = keys ? JSON.parse(keys).default : Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, secret, { auth: { persistSession: false } })
  const { data: { user } } = await admin.auth.getUser(req.headers.get('Authorization')?.replace('Bearer ', '') ?? '')
  if (!user) return reply(401, 'Please sign in again')
  const { data: me } = await admin.from('profiles').select('role,active').eq('id', user.id).single()
  if (me?.role !== 'owner' || !me.active) return reply(403, 'Only the owner can do this')
  const body = await req.json()
  if (String(body.password ?? '').length < 8) return reply(400, 'Password needs 8 or more characters')
  if (body.action === 'password') {
    const { error } = await admin.auth.admin.updateUserById(body.id, { password: body.password })
    return error ? reply(400, error.message) : reply(200, 'Password changed')
  }
  if (!roles.includes(body.role)) return reply(400, 'Choose a staff role')
  const { data, error } = await admin.auth.admin.createUser({ email: body.email, password: body.password, email_confirm: true })
  if (error) return reply(400, error.message)
  const saved = await admin.from('profiles').update({ role: body.role, full_name: body.name }).eq('id', data.user.id)
  return saved.error ? reply(500, `Account made, but the role was not set: ${saved.error.message}`) : reply(200, 'Staff account created')
})
