create table public.room_types (id bigint generated always as identity primary key, name text not null unique check (length(trim(name)) >= 2), description text not null default '', capacity int not null default 2 check (capacity between 1 and 20), rate_paisa bigint not null check (rate_paisa > 0), image_url text not null default '', active boolean not null default true);
create table public.rooms (id bigint generated always as identity primary key, number text not null unique, type_id bigint not null references public.room_types, housekeeping text not null default 'ready' check (housekeeping in ('dirty','cleaning','ready','out_of_order')), note text not null default '');
create table public.bookings (id bigint generated always as identity primary key, client_id uuid not null unique, room_id bigint not null references public.rooms, guest_name text not null, phone text not null, guests int not null, check_in date not null, check_out date not null check (check_out > check_in), status text not null default 'booked' check (status in ('booked','checked_in','checked_out','cancelled')), rate_paisa bigint not null, created_at timestamptz not null default now());
create table public.reservations (id bigint generated always as identity primary key, client_id uuid not null unique, table_id bigint not null references public.dining_tables, guest_name text not null, phone text not null, guests int not null, starts_at timestamptz not null, occasion text not null default '', requests text not null default '', status text not null default 'booked' check (status in ('booked','seated','completed','cancelled','no_show')), created_at timestamptz not null default now());
alter table public.table_sessions alter column table_id drop not null, add column booking_id bigint references public.bookings, add column label text, add constraint one_place check (num_nonnulls(table_id, booking_id) = 1);
create unique index one_open_room_session on public.table_sessions (booking_id) where closed_at is null;
alter table public.bills add column room_paisa bigint not null default 0;

create function public.check_guest(p_name text, p_phone text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if length(trim(coalesce(p_name, ''))) < 2 or length(p_name) > 80 then raise exception 'Enter your name'; end if;
  if coalesce(p_phone, '') !~ '^\+?[0-9 -]{7,18}$' then raise exception 'Enter a valid phone number'; end if;
  if not public.has_role('{receptionist,manager,owner}') and (
    (select count(*) from public.reservations where phone = p_phone and status = 'booked') + (select count(*) from public.bookings where phone = p_phone and status = 'booked') >= 3
    or (select count(*) from public.reservations where created_at > now() - interval '10 minutes') + (select count(*) from public.bookings where created_at > now() - interval '10 minutes') >= 20)
  then raise exception 'Too many requests. Please call us.'; end if;
end $$;

create function public.create_reservation(p_client uuid, p_name text, p_phone text, p_guests int, p_date date, p_time time, p_occasion text default '', p_requests text default '') returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_table bigint; v_at timestamptz := (p_date + p_time) at time zone 'Asia/Karachi';
begin
  perform pg_advisory_xact_lock(701);
  select id into v_id from public.reservations where client_id = p_client;
  if v_id is not null then return v_id; end if;
  perform public.check_guest(p_name, p_phone);
  if p_guests is null or p_guests not between 1 and 50 then raise exception 'Enter the number of guests'; end if;
  if v_at is null or v_at <= now() or v_at > now() + interval '90 days' then raise exception 'Choose a time within the next 90 days'; end if;
  select t.id into v_table from public.dining_tables t where t.active and t.seats >= p_guests and not exists (
    select 1 from public.reservations r where r.table_id = t.id and r.status in ('booked','seated') and r.starts_at > v_at - interval '2 hours' and r.starts_at < v_at + interval '2 hours')
    order by t.seats, t.number limit 1;
  if v_table is null then raise exception 'No table is free for that time. Try another time or call us.'; end if;
  insert into public.reservations (client_id, table_id, guest_name, phone, guests, starts_at, occasion, requests)
  values (p_client, v_table, trim(p_name), p_phone, p_guests, v_at, left(coalesce(p_occasion, ''), 80), left(coalesce(p_requests, ''), 300)) returning id into v_id;
  return v_id;
end $$;

create function public.reservation_status(p_id bigint, p_status text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role('{waiter,receptionist,manager,owner}') then raise exception 'Not allowed'; end if;
  if p_status not in ('seated','completed','cancelled','no_show') then raise exception 'Not allowed'; end if;
  update public.reservations set status = p_status where id = p_id and status in ('booked','seated');
  if not found then raise exception 'This reservation can no longer change'; end if;
end $$;

create function public.room_free(p_room bigint, p_in date, p_out date, p_skip bigint default null) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.bookings b where b.room_id = p_room and b.id is distinct from p_skip and b.status in ('booked','checked_in') and b.check_in < p_out
    and (case when b.status = 'checked_in' and b.check_out < (now() at time zone 'Asia/Karachi')::date then (now() at time zone 'Asia/Karachi')::date + 1 else b.check_out end) > p_in) $$;

create function public.room_availability(p_in date, p_out date) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'description', t.description, 'capacity', t.capacity, 'rate', t.rate_paisa, 'image', t.image_url,
    'free', (select count(*) from public.rooms r where r.type_id = t.id and r.housekeeping <> 'out_of_order' and public.room_free(r.id, p_in, p_out))) order by t.rate_paisa), '[]'::jsonb)
  from public.room_types t where t.active and p_out > p_in $$;

create function public.book_room(p_client uuid, p_type bigint, p_in date, p_out date, p_guests int, p_name text, p_phone text) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_room bigint; ty public.room_types; v_today date := (now() at time zone 'Asia/Karachi')::date;
begin
  perform pg_advisory_xact_lock(702);
  select id into v_id from public.bookings where client_id = p_client;
  if v_id is not null then return v_id; end if;
  perform public.check_guest(p_name, p_phone);
  if p_in is null or p_out is null or p_in < v_today or p_out <= p_in or p_out - p_in > 30 then raise exception 'Check the dates (1 to 30 nights)'; end if;
  select * into ty from public.room_types where id = p_type and active;
  if ty.id is null or p_guests is null or p_guests not between 1 and ty.capacity then raise exception 'Too many guests for this room'; end if;
  select r.id into v_room from public.rooms r where r.type_id = p_type and r.housekeeping <> 'out_of_order' and public.room_free(r.id, p_in, p_out) order by r.number limit 1;
  if v_room is null then raise exception 'No room of this type is free on those dates'; end if;
  insert into public.bookings (client_id, room_id, guest_name, phone, guests, check_in, check_out, rate_paisa)
  values (p_client, v_room, trim(p_name), p_phone, p_guests, p_in, p_out, ty.rate_paisa) returning id into v_id;
  return v_id;
end $$;

create function public.booking_action(p_booking bigint, p_action text, p_out date default null) returns void language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_today date := (now() at time zone 'Asia/Karachi')::date;
begin
  if not public.has_role('{receptionist,manager,owner}') then raise exception 'Not allowed'; end if;
  perform pg_advisory_xact_lock(702);
  select * into b from public.bookings where id = p_booking for update;
  if p_action = 'check_in' and b.status = 'booked' then
    if v_today < b.check_in or v_today >= b.check_out then raise exception 'Check-in is only on the stay dates'; end if;
    if exists (select 1 from public.bookings where room_id = b.room_id and status = 'checked_in') then raise exception 'The room is still occupied'; end if;
    if not exists (select 1 from public.rooms where id = b.room_id and housekeeping = 'ready') then raise exception 'The room is not ready'; end if;
    update public.bookings set status = 'checked_in' where id = b.id;
    insert into public.table_sessions (booking_id, label, guests) select b.id, 'Room ' || number, b.guests from public.rooms where id = b.room_id;
  elsif p_action = 'cancel' and b.status = 'booked' then
    update public.bookings set status = 'cancelled' where id = b.id;
  elsif p_action = 'dates' and b.status in ('booked','checked_in') then
    if p_out is null or p_out <= b.check_in or p_out < v_today then raise exception 'Choose a valid check-out date'; end if;
    if not public.room_free(b.room_id, b.check_in, p_out, b.id) then raise exception 'The room is booked by someone else on those nights'; end if;
    if exists (select 1 from public.bills x join public.table_sessions s on s.id = x.session_id where s.booking_id = b.id) then raise exception 'The bill is already made'; end if;
    update public.bookings set check_out = p_out where id = b.id;
  else raise exception 'This action is not possible now';
  end if;
end $$;

create function public.create_room_bill(p_booking bigint) returns bigint language plpgsql security definer set search_path = '' as $$
declare b public.bookings; st public.settings; s bigint; v_id bigint; food bigint; sv bigint; tx bigint; room bigint;
begin
  if not public.has_role('{receptionist,cashier,manager,owner}') then raise exception 'Not allowed'; end if;
  select * into b from public.bookings where id = p_booking and status = 'checked_in' for update;
  if b.id is null then raise exception 'This guest is not checked in'; end if;
  if (now() at time zone 'Asia/Karachi')::date > b.check_out then raise exception 'Extend the stay first'; end if;
  select id into s from public.table_sessions where booking_id = b.id and closed_at is null;
  select id into v_id from public.bills where session_id = s;
  if v_id is not null then return v_id; end if;
  if exists (select 1 from public.orders where session_id = s and status not in ('served','cancelled')) then raise exception 'Serve or cancel every room order first'; end if;
  select coalesce(sum(i.qty * i.unit_paisa), 0) into food from public.order_items i join public.orders o on o.id = i.order_id where o.session_id = s and o.status = 'served';
  select * into st from public.settings where id = 1;
  sv := round(food * st.service_bp / 10000.0); tx := round(food * st.tax_bp / 10000.0);
  room := (b.check_out - b.check_in) * b.rate_paisa;
  insert into public.bills (session_id, subtotal_paisa, discount_paisa, service_paisa, tax_paisa, room_paisa, total_paisa, created_by)
  values (s, food, 0, sv, tx, room, food + sv + tx + room, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create function public.room_left() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.bookings set status = 'checked_out' where id = new.booking_id;
  update public.rooms set housekeeping = 'dirty' where id = (select room_id from public.bookings where id = new.booking_id);
  return new;
end $$;
create trigger room_left after update of closed_at on public.table_sessions for each row when (new.closed_at is not null and new.booking_id is not null) execute function public.room_left();

create function public.set_housekeeping(p_room bigint, p_status text, p_note text default '') returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role('{housekeeping,receptionist,manager,owner}') then raise exception 'Not allowed'; end if;
  if p_status = 'out_of_order' and exists (select 1 from public.bookings where room_id = p_room and status = 'checked_in') then raise exception 'A guest is in this room'; end if;
  update public.rooms set housekeeping = p_status, note = left(coalesce(p_note, ''), 200) where id = p_room;
end $$;

create function public.hotel_report(p_from date, p_to date) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.has_role('{manager,owner}') then jsonb_build_object(
    'room_sales', (select coalesce(sum(room_paisa), 0) from public.bills where (paid_at at time zone 'Asia/Karachi')::date between p_from and p_to),
    'occupied', (select count(*) from public.bookings where status = 'checked_in'), 'rooms', (select count(*) from public.rooms)) end $$;

alter table public.room_types enable row level security;
alter table public.rooms enable row level security;
alter table public.bookings enable row level security;
alter table public.reservations enable row level security;
revoke all on public.room_types, public.rooms, public.bookings, public.reservations from anon, authenticated;
grant select on public.room_types to anon, authenticated;
grant select on public.rooms, public.bookings, public.reservations to authenticated;
grant insert, update on public.room_types to authenticated;
grant insert (number, type_id) on public.rooms to authenticated;
create policy rt_read on public.room_types for select using (true);
create policy rt_add on public.room_types for insert to authenticated with check (public.has_role('{manager,owner}'));
create policy rt_edit on public.room_types for update to authenticated using (public.has_role('{manager,owner}'));
create policy room_read on public.rooms for select to authenticated using (public.has_role('{housekeeping,receptionist,manager,owner}'));
create policy room_add on public.rooms for insert to authenticated with check (public.has_role('{manager,owner}'));
create policy book_read on public.bookings for select to authenticated using (public.has_role('{receptionist,cashier,manager,owner}'));
create policy res_read on public.reservations for select to authenticated using (public.has_role('{waiter,receptionist,manager,owner}'));
alter policy s_read on public.table_sessions using (public.has_role('{waiter,manager,owner,cashier,cook,receptionist}'));
alter policy o_read on public.orders using (public.has_role('{waiter,manager,owner,cashier,cook,receptionist}'));
alter policy i_read on public.order_items using (public.has_role('{waiter,manager,owner,cashier,cook,receptionist}'));

drop function public.place_order(uuid, jsonb, bigint, uuid, int);
create function public.place_order(p_client uuid, p_items jsonb, p_table bigint default null, p_token uuid default null, p_guests int default 1, p_booking bigint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare r public.bookings; t public.dining_tables; d public.menu_items; it jsonb; s bigint; o bigint; a text;
  v_price int; v_extra int; v_detail text; v_now time := (now() at time zone 'Asia/Karachi')::time;
begin
  if p_booking is not null then
    if not public.has_role('{waiter,receptionist,manager,owner}') then raise exception 'Not allowed'; end if;
    select * into r from public.bookings where id = p_booking and status = 'checked_in' for update;
    if r.id is null then raise exception 'This guest is not checked in'; end if;
  elsif p_token is null then
    if not public.has_role('{waiter,manager,owner}') then raise exception 'Not allowed'; end if;
    select * into t from public.dining_tables where id = p_table and active for update;
  else
    select * into t from public.dining_tables where token = p_token and active for update;
  end if;
  if p_booking is null and t.id is null then raise exception 'Table not found'; end if;
  select x.id into o from public.orders x join public.table_sessions y on y.id = x.session_id where x.client_id = p_client and (y.table_id = t.id or y.booking_id = p_booking);
  if o is not null then return o; end if;
  if coalesce(jsonb_array_length(p_items), 0) not between 1 and 40 then raise exception 'Add 1 to 40 items'; end if;
  select id into s from public.table_sessions where (table_id = t.id or booking_id = p_booking) and closed_at is null;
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

create or replace function public.sales_report(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not public.has_role('{manager,owner}') then raise exception 'Not allowed'; end if;
  with b as (select *, (paid_at at time zone 'Asia/Karachi')::date as day from public.bills where (paid_at at time zone 'Asia/Karachi')::date between p_from and p_to),
  i as (select x.*, o.waiter_id from public.order_items x join public.orders o on o.id = x.order_id join b on b.session_id = o.session_id where o.status = 'served'),
  o as (select * from public.orders where (created_at at time zone 'Asia/Karachi')::date between p_from and p_to and status <> 'cancelled'),
  f as (select * from public.refunds where (created_at at time zone 'Asia/Karachi')::date between p_from and p_to),
  e as (select * from public.expenses where spent_on between p_from and p_to),
  names as (select name from public.menu_items union select name from i)
  select jsonb_build_object(
    'bills', (select count(*) from b),
    'sales', (select coalesce(sum(total_paisa), 0) from b),
    'discount', (select coalesce(sum(discount_paisa), 0) from b),
    'tax', (select coalesce(sum(tax_paisa), 0) from b),
    'refunds', (select coalesce(sum(amount_paisa), 0) from f),
    'expenses', (select coalesce(sum(amount_paisa), 0) from e),
    'orders', (select count(*) from o),
    'occupied', (select count(*) from public.table_sessions where closed_at is null and table_id is not null),
    'late_now', (select count(*) from public.orders where status in ('accepted','preparing') and due_at < now()),
    'prep_minutes', (select round(avg(extract(epoch from ready_at - accepted_at)) / 60, 1) from o where ready_at is not null),
    'late_orders', (select count(*) from o where ready_at > due_at),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('label', day, 'value', v) order by day), '[]') from (select day, sum(total_paisa) v from b group by day) x),
    'by_hour', (select coalesce(jsonb_agg(jsonb_build_object('label', h, 'value', v) order by h), '[]') from (select extract(hour from created_at at time zone 'Asia/Karachi')::int h, count(*) v from o group by 1) x),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('label', name, 'qty', q, 'value', v) order by q desc, name), '[]') from (select n.name, coalesce(sum(i.qty), 0) q, coalesce(sum(i.qty * i.unit_paisa), 0) v from names n left join i on i.name = n.name group by n.name) x),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('label', name, 'value', v) order by v desc), '[]') from (select coalesce(c.name, 'Removed dishes') as name, sum(i.qty * i.unit_paisa) v from i left join public.menu_items m on m.id = i.dish_id left join public.categories c on c.id = m.category_id group by 1) x),
    'methods', (select coalesce(jsonb_agg(jsonb_build_object('label', method, 'value', v)), '[]') from (select method, sum(amount_paisa) v from public.payments where (created_at at time zone 'Asia/Karachi')::date between p_from and p_to group by method) x),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('label', name, 'value', v) order by v desc), '[]') from (select coalesce(p.full_name, 'QR orders') as name, sum(i.qty * i.unit_paisa) v from i left join public.profiles p on p.id = i.waiter_id group by 1) x)
  ) into r;
  return r;
end $$;

create or replace function public.day_report(p_date date) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.has_role('{cashier,manager,owner}') then (
    select jsonb_build_object('bills', count(*), 'room', coalesce(sum(room_paisa), 0), 'subtotal', coalesce(sum(subtotal_paisa), 0), 'discount', coalesce(sum(discount_paisa), 0),
      'service', coalesce(sum(service_paisa), 0), 'tax', coalesce(sum(tax_paisa), 0), 'total', coalesce(sum(total_paisa), 0),
      'refunds', (select coalesce(sum(amount_paisa), 0) from public.refunds where (created_at at time zone 'Asia/Karachi')::date = p_date),
      'collected', (select coalesce(jsonb_object_agg(method, amount), '{}'::jsonb) from (
        select method, sum(amount_paisa) amount from public.payments where (created_at at time zone 'Asia/Karachi')::date = p_date group by method) m))
    from public.bills where (paid_at at time zone 'Asia/Karachi')::date = p_date) end $$;
