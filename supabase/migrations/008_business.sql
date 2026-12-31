create table public.suppliers (id bigint generated always as identity primary key, name text not null check (length(trim(name)) >= 2), phone text not null default '');
create table public.ingredients (id bigint generated always as identity primary key, name text not null unique, unit text not null default 'kg', stock numeric(12,3) not null default 0, low_at numeric(12,3) not null default 0, expires_on date);
create table public.recipes (id bigint generated always as identity primary key, dish_id bigint not null references public.menu_items on delete cascade, ingredient_id bigint not null references public.ingredients, qty numeric(12,3) not null check (qty > 0), unique (dish_id, ingredient_id));
create table public.stock_moves (id bigint generated always as identity primary key, ingredient_id bigint not null references public.ingredients, change numeric(12,3) not null, kind text not null check (kind in ('purchase','sale','waste','count')), note text not null default '', cost_paisa bigint not null default 0, supplier_id bigint references public.suppliers on delete set null, at timestamptz not null default now());
create table public.customers (id bigint generated always as identity primary key, name text not null check (length(trim(name)) >= 2), phone text not null unique, vip boolean not null default false, preferences text not null default '', allergies text not null default '', birthday date, anniversary date, points int not null default 0 check (points >= 0));
create table public.coupons (id bigint generated always as identity primary key, code text not null unique, percent int not null check (percent between 1 and 100), expires_on date, uses_left int not null default 100 check (uses_left >= 0), active boolean not null default true);
create table public.attendance (id bigint generated always as identity primary key, user_id uuid not null references public.profiles on delete cascade, clock_in timestamptz not null default now(), clock_out timestamptz);
create table public.events (id bigint generated always as identity primary key, client_id uuid not null unique, name text not null, phone text not null, event_date date not null, guests int not null check (guests between 1 and 2000), details text not null default '', status text not null default 'enquiry' check (status in ('enquiry','quoted','confirmed','completed','cancelled')), quote_paisa bigint not null default 0, created_at timestamptz not null default now());
create table public.event_payments (id bigint generated always as identity primary key, event_id bigint not null references public.events, amount_paisa bigint not null check (amount_paisa > 0), method text not null check (method in ('cash','card','jazzcash','easypaisa','bank')), at timestamptz not null default now());
create table public.feedback (id bigint generated always as identity primary key, client_id uuid not null unique, rating int not null check (rating between 1 and 5), comment text not null default '', created_at timestamptz not null default now());
alter table public.orders add column stock_taken boolean not null default false;
alter table public.bills add column customer_id bigint references public.customers on delete set null, add column coupon_id bigint references public.coupons on delete set null, add column points_used int not null default 0, add column rewarded boolean not null default false;

create function public.move_stock() returns trigger language plpgsql security definer set search_path = '' as $$
begin update public.ingredients set stock = stock + new.change where id = new.ingredient_id; return new; end $$;
create trigger move_stock after insert on public.stock_moves for each row execute function public.move_stock();

create function public.take_stock() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('ready','served') and not old.stock_taken then
    insert into public.stock_moves (ingredient_id, change, kind, note)
    select r.ingredient_id, -(i.qty * r.qty), 'sale', 'Order ' || new.id from public.order_items i join public.recipes r on r.dish_id = i.dish_id where i.order_id = new.id;
    new.stock_taken := true;
  end if;
  return new;
end $$;
create trigger take_stock before update of status on public.orders for each row execute function public.take_stock();

create function public.stock_action(p_ingredient bigint, p_kind text, p_qty numeric, p_note text default '', p_cost bigint default 0, p_supplier bigint default null, p_expires date default null) returns void language plpgsql security definer set search_path = '' as $$
declare i public.ingredients;
begin
  if not public.has_role('{manager,owner}') then raise exception 'Not allowed'; end if;
  select * into i from public.ingredients where id = p_ingredient for update;
  if i.id is null or p_qty is null or p_qty < 0 or (p_kind <> 'count' and p_qty = 0) then raise exception 'Choose an ingredient and a valid quantity'; end if;
  if p_kind = 'waste' and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Write why it was wasted'; end if;
  insert into public.stock_moves (ingredient_id, change, kind, note, cost_paisa, supplier_id)
  values (i.id, case p_kind when 'purchase' then p_qty when 'waste' then -p_qty when 'count' then p_qty - i.stock end, p_kind, coalesce(p_note, ''), case when p_kind = 'purchase' then coalesce(p_cost, 0) else 0 end, p_supplier);
  if p_kind = 'purchase' then
    update public.ingredients set expires_on = coalesce(p_expires, expires_on) where id = i.id;
    if p_cost > 0 then insert into public.expenses (spent_on, category, note, amount_paisa) values ((now() at time zone 'Asia/Karachi')::date, 'Purchases', i.name, p_cost); end if;
  end if;
end $$;

create function public.apply_reward(p_bill bigint, p_phone text default '', p_coupon text default '', p_points int default 0) returns void language plpgsql security definer set search_path = '' as $$
declare b public.bills; c public.customers; k public.coupons; st public.settings; v_add bigint := 0; disc bigint; sv bigint; tx bigint; total bigint;
begin
  if not public.has_role('{cashier,manager,owner}') then raise exception 'Not allowed'; end if;
  select * into b from public.bills where id = p_bill for update;
  if b.id is null or b.paid_at is not null or exists (select 1 from public.payments where bill_id = p_bill) then raise exception 'Add rewards before any payment'; end if;
  if b.rewarded then raise exception 'A reward is already on this bill'; end if;
  if trim(coalesce(p_phone, '')) <> '' then
    select * into c from public.customers where phone = trim(p_phone) for update;
    if c.id is null then raise exception 'No customer has this phone number'; end if;
  end if;
  if trim(coalesce(p_coupon, '')) <> '' then
    select * into k from public.coupons where lower(code) = lower(trim(p_coupon)) and active and uses_left > 0 and (expires_on is null or expires_on >= (now() at time zone 'Asia/Karachi')::date) for update;
    if k.id is null then raise exception 'This coupon is not valid'; end if;
    v_add := round(b.subtotal_paisa * k.percent / 100.0);
  end if;
  if coalesce(p_points, 0) < 0 or coalesce(p_points, 0) > coalesce(c.points, 0) then raise exception 'Not enough points'; end if;
  v_add := v_add + coalesce(p_points, 0) * 100;
  if c.id is null and v_add = 0 then raise exception 'Enter a customer phone or a coupon'; end if;
  select * into st from public.settings where id = 1;
  disc := least(b.subtotal_paisa, b.discount_paisa + v_add);
  sv := round((b.subtotal_paisa - disc) * st.service_bp / 10000.0);
  tx := round((b.subtotal_paisa - disc) * st.tax_bp / 10000.0);
  total := b.subtotal_paisa - disc + sv + tx + b.room_paisa;
  if total <= 0 then raise exception 'A reward cannot cover the whole bill'; end if;
  update public.bills set discount_paisa = disc, service_paisa = sv, tax_paisa = tx, total_paisa = total, customer_id = c.id, coupon_id = k.id, points_used = coalesce(p_points, 0), rewarded = true where id = b.id;
  update public.coupons set uses_left = uses_left - 1 where id = k.id;
  update public.customers set points = points - coalesce(p_points, 0) where id = c.id;
end $$;

create function public.earn_points() returns trigger language plpgsql security definer set search_path = '' as $$
begin update public.customers set points = points + (new.total_paisa / 10000)::int where id = new.customer_id; return new; end $$;
create trigger earn_points after update of paid_at on public.bills for each row when (old.paid_at is null and new.paid_at is not null) execute function public.earn_points();

create function public.return_reward() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.coupons set uses_left = uses_left + 1 where id = old.coupon_id;
  update public.customers set points = points + old.points_used where id = old.customer_id;
  return old;
end $$;
create trigger return_reward before delete on public.bills for each row execute function public.return_reward();

create function public.clock() returns text language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role('{owner,manager,waiter,cook,cashier,receptionist,housekeeping}') then raise exception 'Staff only'; end if;
  perform 1 from public.profiles where id = auth.uid() for update;
  update public.attendance set clock_out = now() where user_id = auth.uid() and clock_out is null;
  if found then return 'out'; end if;
  insert into public.attendance (user_id) values (auth.uid());
  return 'in';
end $$;

create function public.event_enquiry(p_client uuid, p_name text, p_phone text, p_date date, p_guests int, p_details text default '') returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(703);
  if exists (select 1 from public.events where client_id = p_client) then return; end if;
  perform public.check_guest(p_name, p_phone);
  if (select count(*) from public.events where created_at > now() - interval '10 minutes') >= 10 then raise exception 'Too many requests. Please call us.'; end if;
  if p_date is null or p_date < (now() at time zone 'Asia/Karachi')::date then raise exception 'Choose a future date'; end if;
  insert into public.events (client_id, name, phone, event_date, guests, details) values (p_client, trim(p_name), p_phone, p_date, p_guests, left(coalesce(p_details, ''), 500));
end $$;

create function public.event_update(p_id bigint, p_status text, p_quote bigint) returns void language plpgsql security definer set search_path = '' as $$
declare paid bigint;
begin
  if not public.has_role('{receptionist,manager,owner}') then raise exception 'Not allowed'; end if;
  perform 1 from public.events where id = p_id for update;
  select coalesce(sum(amount_paisa), 0) into paid from public.event_payments where event_id = p_id;
  if p_status not in ('quoted','confirmed','completed','cancelled') then raise exception 'Not allowed'; end if;
  if p_status <> 'cancelled' and (p_quote is null or p_quote <= 0 or p_quote < paid) then raise exception 'Enter a quotation that covers the money already received'; end if;
  update public.events set status = p_status, quote_paisa = coalesce(p_quote, quote_paisa) where id = p_id;
end $$;

create function public.event_pay(p_id bigint, p_amount bigint, p_method text) returns void language plpgsql security definer set search_path = '' as $$
declare e public.events; paid bigint;
begin
  if not public.has_role('{receptionist,manager,owner}') then raise exception 'Not allowed'; end if;
  select * into e from public.events where id = p_id for update;
  select coalesce(sum(amount_paisa), 0) into paid from public.event_payments where event_id = p_id;
  if e.id is null or e.status not in ('quoted','confirmed','completed') or p_amount is null or p_amount <= 0 or p_amount > e.quote_paisa - paid then raise exception 'Amount is not valid'; end if;
  insert into public.event_payments (event_id, amount_paisa, method) values (p_id, p_amount, p_method);
end $$;

create function public.submit_feedback(p_client uuid, p_rating int, p_comment text default '') returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.feedback where client_id = p_client) then return; end if;
  if (select count(*) from public.feedback where created_at > now() - interval '10 minutes') >= 20 then raise exception 'Please try again later'; end if;
  insert into public.feedback (client_id, rating, comment) values (p_client, p_rating, left(coalesce(p_comment, ''), 500));
end $$;

do $$ declare t text; begin
  foreach t in array array['suppliers','ingredients','recipes','stock_moves','customers','coupons','attendance','events','event_payments','feedback'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
grant insert (name, phone), update (name, phone), delete on public.suppliers to authenticated;
grant insert (name, unit, low_at, expires_on), update (name, unit, low_at, expires_on), delete on public.ingredients to authenticated;
grant insert, delete on public.recipes to authenticated;
grant insert (name, phone, vip, preferences, allergies, birthday, anniversary), update (name, phone, vip, preferences, allergies, birthday, anniversary), delete on public.customers to authenticated;
grant insert (code, percent, expires_on, uses_left, active), update (code, percent, expires_on, uses_left, active), delete on public.coupons to authenticated;
create policy a on public.suppliers to authenticated using (public.has_role('{manager,owner}')) with check (public.has_role('{manager,owner}'));
create policy a on public.ingredients to authenticated using (public.has_role('{manager,owner}')) with check (public.has_role('{manager,owner}'));
create policy a on public.recipes to authenticated using (public.has_role('{manager,owner}')) with check (public.has_role('{manager,owner}'));
create policy a on public.stock_moves for select to authenticated using (public.has_role('{manager,owner}'));
create policy r on public.customers for select to authenticated using (public.has_role('{waiter,cashier,receptionist,manager,owner}'));
create policy w on public.customers to authenticated using (public.has_role('{receptionist,manager,owner}')) with check (public.has_role('{receptionist,manager,owner}'));
create policy r on public.coupons for select to authenticated using (public.has_role('{cashier,manager,owner}'));
create policy w on public.coupons to authenticated using (public.has_role('{manager,owner}')) with check (public.has_role('{manager,owner}'));
create policy a on public.attendance for select to authenticated using (user_id = auth.uid() or public.has_role('{manager,owner}'));
create policy a on public.events for select to authenticated using (public.has_role('{receptionist,manager,owner}'));
create policy a on public.event_payments for select to authenticated using (public.has_role('{receptionist,manager,owner}'));
create policy a on public.feedback for select to authenticated using (public.has_role('{manager,owner}'));
create policy profiles_manager on public.profiles for select to authenticated using (public.has_role('{manager}'));
grant select, update on public.profiles to service_role;
