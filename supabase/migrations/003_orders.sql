create function public.has_role(r text[]) returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce(public.my_role()::text = any(r), false) $$;

create table public.dining_tables (
  id bigint generated always as identity primary key,
  number int not null unique check (number > 0),
  seats int not null default 4 check (seats between 1 and 50),
  token uuid not null unique default gen_random_uuid(),
  active boolean not null default true,
  waiter_called boolean not null default false,
  bill_requested boolean not null default false
);
create table public.table_sessions (
  id bigint generated always as identity primary key,
  table_id bigint not null references public.dining_tables,
  guests int not null default 1 check (guests between 1 and 100),
  opened_at timestamptz not null default now(), closed_at timestamptz
);
create unique index one_open_session on public.table_sessions (table_id) where closed_at is null;
create table public.orders (
  id bigint generated always as identity primary key,
  session_id bigint not null references public.table_sessions,
  client_id uuid not null unique,
  source text not null check (source in ('waiter','qr')),
  waiter_id uuid references public.profiles on delete set null,
  status text not null default 'pending' check (status in ('pending','accepted','preparing','ready','served','cancelled')),
  cancel_reason text, created_at timestamptz not null default now()
);
create table public.order_items (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders on delete cascade,
  dish_id bigint references public.menu_items on delete set null,
  name text not null, detail text not null default '', note text not null default '',
  qty int not null check (qty between 1 and 50), unit_paisa int not null, prep_minutes int not null
);

create function public.place_order(p_client uuid, p_items jsonb, p_table bigint default null, p_token uuid default null, p_guests int default 1)
returns bigint language plpgsql security definer set search_path = '' as $$
declare t public.dining_tables; d public.menu_items; it jsonb; s bigint; o bigint; a text;
  v_price int; v_extra int; v_detail text; v_now time := (now() at time zone 'Asia/Karachi')::time;
begin
  if p_token is null then
    if not public.has_role('{waiter,manager,owner}') then raise exception 'Not allowed'; end if;
    select * into t from public.dining_tables where id = p_table and active for update;
  else
    select * into t from public.dining_tables where token = p_token and active for update;
  end if;
  if t.id is null then raise exception 'Table not found'; end if;
  select x.id into o from public.orders x join public.table_sessions y on y.id = x.session_id where x.client_id = p_client and y.table_id = t.id;
  if o is not null then return o; end if;
  if coalesce(jsonb_array_length(p_items), 0) not between 1 and 40 then raise exception 'Add 1 to 40 items'; end if;
  select id into s from public.table_sessions where table_id = t.id and closed_at is null;
  if s is null then insert into public.table_sessions (table_id, guests) values (t.id, p_guests) returning id into s; end if;
  if p_token is not null and (select count(*) from public.orders where session_id = s and source = 'qr' and created_at > now() - interval '5 minutes') >= 3 then
    raise exception 'Please wait a few minutes or call a waiter';
  end if;
  insert into public.orders (session_id, client_id, source, waiter_id)
  values (s, p_client, case when p_token is null then 'waiter' else 'qr' end, case when p_token is null then auth.uid() end) returning id into o;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into d from public.menu_items where id = (it->>'dish_id')::bigint and available;
    if d.id is null then raise exception 'A dish is sold out or no longer on the menu'; end if;
    v_detail := '';
    if jsonb_array_length(d.sizes) > 0 then
      select (x->>'price_paisa')::int into v_price from jsonb_array_elements(d.sizes) x where x->>'name' = it->>'size' limit 1;
      if v_price is null then raise exception 'Choose a size for %', d.name; end if;
      v_detail := it->>'size';
    elsif d.deal_paisa is not null and (d.deal_from is null or d.deal_to is null or
        case when d.deal_from <= d.deal_to then v_now >= d.deal_from and v_now < d.deal_to else v_now >= d.deal_from or v_now < d.deal_to end) then
      v_price := d.deal_paisa;
    else v_price := d.price_paisa;
    end if;
    for a in select jsonb_array_elements_text(coalesce(it->'addons', '[]'::jsonb)) loop
      select (x->>'price_paisa')::int into v_extra from jsonb_array_elements(d.addons) x where x->>'name' = a limit 1;
      if v_extra is null then raise exception 'An add-on is not available for %', d.name; end if;
      v_price := v_price + v_extra;
      v_detail := concat_ws(', ', nullif(v_detail, ''), a);
    end loop;
    insert into public.order_items (order_id, dish_id, name, detail, note, qty, unit_paisa, prep_minutes)
    values (o, d.id, d.name, v_detail, left(coalesce(it->>'note', ''), 200), (it->>'qty')::int, v_price, d.prep_minutes);
  end loop;
  return o;
end $$;

create function public.guest_view(p_token uuid, p_ids uuid[]) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('table', t.number, 'orders', coalesce((
    select jsonb_agg(jsonb_build_object('id', o.client_id, 'status', o.status,
      'items', (select jsonb_agg(format('%s × %s', i.qty, i.name)) from public.order_items i where i.order_id = o.id)) order by o.id)
    from public.orders o where o.client_id = any(p_ids)), '[]'::jsonb))
  from public.dining_tables t where t.token = p_token and t.active $$;

create function public.guest_signal(p_token uuid, p_kind text) returns void language plpgsql security definer set search_path = '' as $$
declare t public.dining_tables;
begin
  select * into t from public.dining_tables where token = p_token and active for update;
  if t.id is null then raise exception 'Table not found'; end if;
  if p_kind = 'bill' then
    if not exists (select 1 from public.table_sessions where table_id = t.id and closed_at is null) then raise exception 'There is no order on this table yet'; end if;
    update public.dining_tables set bill_requested = true where id = t.id;
  else update public.dining_tables set waiter_called = true where id = t.id;
  end if;
end $$;

create function public.set_order_status(p_order bigint, p_status text, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
declare cur text;
begin
  if not public.has_role('{waiter,manager,owner}') then raise exception 'Not allowed'; end if;
  select status into cur from public.orders where id = p_order for update;
  if cur is null or cur in ('served','cancelled') then raise exception 'This order can no longer change'; end if;
  if p_status = 'cancelled' then
    if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Write a reason'; end if;
    if cur <> 'pending' and not public.has_role('{manager,owner}') then raise exception 'A manager must cancel this order'; end if;
  elsif p_status is distinct from 'served' then raise exception 'Not allowed';
  end if;
  update public.orders set status = p_status, cancel_reason = p_reason where id = p_order;
end $$;

create function public.table_action(p_table bigint, p_action text, p_target bigint default null) returns void language plpgsql security definer set search_path = '' as $$
declare s bigint; s2 bigint;
begin
  if not public.has_role('{waiter,manager,owner,cashier}') then raise exception 'Not allowed'; end if;
  perform 1 from public.dining_tables where id in (p_table, p_target) order by id for update;
  if p_action = 'ack' then update public.dining_tables set waiter_called = false where id = p_table; return; end if;
  select id into s from public.table_sessions where table_id = p_table and closed_at is null;
  if s is null then raise exception 'This table has no open bill'; end if;
  if p_action = 'bill' then
    update public.dining_tables set bill_requested = true where id = p_table;
  elsif p_action = 'close' then
    if exists (select 1 from public.orders where session_id = s and status not in ('served','cancelled')) then raise exception 'Serve or cancel every order first'; end if;
    update public.table_sessions set closed_at = now() where id = s;
    update public.dining_tables set bill_requested = false, waiter_called = false where id = p_table;
  elsif p_action = 'move' then
    if p_target is null or p_target = p_table or not exists (select 1 from public.dining_tables where id = p_target and active) then raise exception 'Choose another table'; end if;
    select id into s2 from public.table_sessions where table_id = p_target and closed_at is null;
    if s2 is null then update public.table_sessions set table_id = p_target where id = s;
    else
      update public.orders set session_id = s2 where session_id = s;
      update public.table_sessions set guests = least(100, guests + (select guests from public.table_sessions where id = s)) where id = s2;
      delete from public.table_sessions where id = s;
    end if;
    update public.dining_tables n set bill_requested = n.bill_requested or f.bill_requested, waiter_called = n.waiter_called or f.waiter_called
      from public.dining_tables f where n.id = p_target and f.id = p_table;
    update public.dining_tables set bill_requested = false, waiter_called = false where id = p_table;
  else raise exception 'Unknown action';
  end if;
end $$;

alter table public.dining_tables enable row level security;
alter table public.table_sessions enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
revoke all on public.dining_tables, public.table_sessions, public.orders, public.order_items from anon, authenticated;
grant select on public.dining_tables, public.table_sessions, public.orders, public.order_items to authenticated;
grant insert (number, seats), update (number, seats, active) on public.dining_tables to authenticated;
create policy t_read on public.dining_tables for select to authenticated using (public.has_role('{waiter,manager,owner,cashier,cook}'));
create policy s_read on public.table_sessions for select to authenticated using (public.has_role('{waiter,manager,owner,cashier,cook}'));
create policy o_read on public.orders for select to authenticated using (public.has_role('{waiter,manager,owner,cashier,cook}'));
create policy i_read on public.order_items for select to authenticated using (public.has_role('{waiter,manager,owner,cashier,cook}'));
create policy t_add on public.dining_tables for insert to authenticated with check (public.has_role('{owner,manager}'));
create policy t_edit on public.dining_tables for update to authenticated using (public.has_role('{owner,manager}'));
